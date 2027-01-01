/**
 * Reframe step (camera#209): after the whole camera image is recorded, the fan sees it under the
 * frame, moves and zooms it, or shows everything, then continues. The default is the largest
 * crop that fills the frame, centred, which is what the old capture produced.
 *
 * The same renderer (lib/camera/reframe-render.ts) draws the preview and the final crop, so the
 * result is what was on screen. The geometry is pure and unit-tested (lib/camera/reframe.ts).
 *
 * Controls: drag to move, pinch or wheel to zoom, arrow keys to move, plus and minus to zoom, a
 * GDS slider and mode control, Reset, Retake and Continue. This is the one screen between taking the
 * photo and saving it (camera#344): Continue hands the crop over, uploads the confirmed photo, then
 * lets the page continue or save. What the page needs to say before the save (a notice, the gallery
 * permission) goes in as children, above the buttons; `busy` keeps the buttons locked during upload/save.
 */

'use client';

import { useCallback, useEffect, useId, useMemo, useRef, useState, type ReactNode } from 'react';
import { Button } from '@mantine/core';
import { GdsSegmentedControl, GdsSlider } from '@sovereignsquad/gds-core/client';
import { DEFAULT_EVENT_BUTTON_SIZE, type EventButtonSize } from '@/lib/events/visual-settings';
import FrameTerritories from '@/components/capture/FrameTerritories';
import type { Territory } from '@/lib/frame/capture';
import { capCanvasSize, detectTouchPrimaryDevice } from '@/lib/camera/constraints';
import { blobToDataUrl, type FullFrameCapture } from '@/lib/camera/frame-capture';
import {
  MAX_ZOOM,
  canShowEverything as canShowEverythingFor,
  clampView,
  defaultView,
  fitView,
  minZoom,
  modeOf,
  panView,
  toReframeRecord,
  viewBoxOf,
  zoomView,
  type ReframeMode,
  type ReframeRecord,
  type ReframeView,
} from '@/lib/camera/reframe';
import { renderReframe } from '@/lib/camera/reframe-render';
import { useT } from '@/components/i18n/UiLanguageProvider';

/** The frame-less crop (what the composite step uses) and how it was made. */
export interface ReframeResult {
  blob: Blob;
  dataUrl: string;
  width: number;
  height: number;
  record: ReframeRecord;
}

export interface ReframeStepProps {
  capture: FullFrameCapture;
  /** Width over height of the frame the photo is cropped to. */
  frameAspect: number;
  /** The frame overlay, drawn over the preview exactly as in the final composite. */
  frameImageUrl?: string | null;
  /** Layer boxes of the generated event frame, shown as 50% black territories instead of the frame (camera#236). */
  territories?: readonly Territory[];
  buttonSize?: EventButtonSize;
  onDone: (result: ReframeResult) => void | Promise<void>;
  onRetake: () => void;
  labels?: { continue?: string; retake?: string; reset?: string };
  /** True while the page uploads or saves the picture: the buttons stay locked and Continue shows its spinner. */
  busy?: boolean;
  /** Visible status while the page uploads the confirmed picture. */
  busyLabel?: string;
  /** True while something the page must have before the photo can be saved is missing (a required checkbox, issue 558): Continue stays off, Retake still works. */
  continueBlocked?: boolean;
  /** Per-event controls; absent settings preserve the existing behavior. */
  permissions?: { zoomOut?: boolean; zoomIn?: boolean; pan?: boolean };
  /** Shown above the buttons: a notice before the save. */
  children?: ReactNode;
}

interface Source {
  image: CanvasImageSource;
  width: number;
  height: number;
}

const KEY_STEP = 0.04;
const KEY_ZOOM_FACTOR = 1.1;

function loadHtmlImage(url: string, crossOrigin?: string): Promise<HTMLImageElement> {
  return new Promise<HTMLImageElement>((resolve, reject) => {
    const image = new Image();
    if (crossOrigin) image.crossOrigin = crossOrigin;
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error('Failed to load the image'));
    image.src = url;
  });
}

export default function ReframeStep({
  capture,
  frameAspect,
  frameImageUrl,
  territories,
  buttonSize = DEFAULT_EVENT_BUTTON_SIZE,
  onDone,
  onRetake,
  labels,
  busy = false,
  busyLabel,
  continueBlocked = false,
  permissions,
  children,
}: ReframeStepProps) {
  const allowZoomOut = permissions?.zoomOut !== false;
  const allowZoomIn = permissions?.zoomIn !== false;
  const allowPan = permissions?.pan !== false;
  const [source, setSource] = useState<Source | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);
  const [frameImage, setFrameImage] = useState<HTMLImageElement | null>(null);
  const [viewState, setViewState] = useState<ReframeView | null>(null);
  const [stage, setStage] = useState({ width: 0, height: 0 });
  const { t } = useT();
  const [touch] = useState(detectTouchPrimaryDevice);
  const [isFinishing, setIsFinishing] = useState(false);
  // Locked while the crop is made and while the page saves the photo.
  const locked = isFinishing || busy;

  const wrapperRef = useRef<HTMLDivElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const pinchRef = useRef<{ distance: number; zoom: number } | null>(null);
  const instructionsId = useId();

  const initialView = useMemo(() => (source ? defaultView(source.width, source.height) : null), [source]);
  const view = viewState ?? initialView;
  // Handlers read the latest view from a ref, which is updated after render (not during it).
  const viewRef = useRef(view);
  useEffect(() => {
    viewRef.current = view;
  }, [view]);

  // Decode the photo off the main thread when the browser can, with its EXIF orientation applied (a photo from the device's
  // camera is stored sideways with a tag). An engine that does not know `from-image` falls back to an image element, which
  // applies the orientation everywhere.
  useEffect(() => {
    let cancelled = false;
    let bitmap: ImageBitmap | null = null;
    let objectUrl: string | null = null;

    (async () => {
      try {
        if (typeof createImageBitmap === 'function') {
          bitmap = await createImageBitmap(capture.blob, { imageOrientation: 'from-image' }).catch(() => null);
        }
        if (bitmap) {
          if (cancelled) {
            bitmap.close();
            bitmap = null;
            return;
          }
          setSource({ image: bitmap, width: bitmap.width, height: bitmap.height });
        } else {
          objectUrl = URL.createObjectURL(capture.blob);
          const image = await loadHtmlImage(objectUrl);
          if (!cancelled) setSource({ image, width: image.naturalWidth, height: image.naturalHeight });
        }
      } catch (error) {
        console.error('Failed to decode the captured photo:', error);
        if (!cancelled) setLoadFailed(true);
      }
    })();

    return () => {
      cancelled = true;
      bitmap?.close();
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [capture.blob]);

  // The frame overlay is optional; without it the preview simply has no overlay.
  useEffect(() => {
    if (!frameImageUrl) return;
    let cancelled = false;
    loadHtmlImage(frameImageUrl, 'anonymous').then(
      (image) => {
        if (!cancelled) setFrameImage(image);
      },
      (error) => console.error('Failed to load the frame overlay:', error)
    );
    return () => {
      cancelled = true;
      setFrameImage(null);
    };
  }, [frameImageUrl]);

  // The stage has the frame's shape and fills the free space.
  useEffect(() => {
    const wrapper = wrapperRef.current;
    if (!wrapper) return;

    const measure = () => {
      const style = window.getComputedStyle(wrapper);
      const availableWidth = wrapper.clientWidth - (parseFloat(style.paddingLeft) || 0) - (parseFloat(style.paddingRight) || 0);
      const availableHeight = wrapper.clientHeight - (parseFloat(style.paddingTop) || 0) - (parseFloat(style.paddingBottom) || 0);
      if (availableWidth <= 0 || availableHeight <= 0) return;
      const width = Math.min(availableWidth, availableHeight * frameAspect);
      setStage({ width: Math.floor(width), height: Math.floor(width / frameAspect) });
    };

    measure();
    const observer = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(measure) : null;
    observer?.observe(wrapper);
    window.addEventListener('resize', measure);
    return () => {
      observer?.disconnect();
      window.removeEventListener('resize', measure);
    };
  }, [frameAspect]);

  // Draw the preview whenever the view, the image or the frame changes.
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!source || !view || !canvas || stage.width <= 0) return;

    const ratio = Math.min(window.devicePixelRatio || 1, 2);
    const width = Math.max(1, Math.round(stage.width * ratio));
    const height = Math.max(1, Math.round(width / frameAspect));
    if (canvas.width !== width || canvas.height !== height) {
      canvas.width = width;
      canvas.height = height;
    }
    renderReframe(canvas, source.image, source.width, source.height, viewBoxOf(view, source.width, source.height, frameAspect), {
      mirrored: capture.mirrored,
      frame: frameImage,
    });
  }, [source, view, stage.width, frameAspect, frameImage, capture.mirrored]);

  const update = useCallback((next: ReframeView) => setViewState(next), []);

  /** A point of the stage, in CSS pixels, as a point of the source image. */
  const toSourcePoint = useCallback(
    (clientX: number, clientY: number) => {
      const stageEl = stageRef.current;
      const current = viewRef.current;
      if (!stageEl || !source || !current) return null;
      const rect = stageEl.getBoundingClientRect();
      const box = viewBoxOf(current, source.width, source.height, frameAspect);
      const ux = (clientX - rect.left) / rect.width;
      const uy = (clientY - rect.top) / rect.height;
      return { x: box.x + (capture.mirrored ? 1 - ux : ux) * box.width, y: box.y + uy * box.height };
    },
    [source, frameAspect, capture.mirrored]
  );

  /** Moves the image by `dxPx`, `dyPx` stage pixels, like a finger dragging it. */
  const dragBy = useCallback(
    (dxPx: number, dyPx: number) => {
      const current = viewRef.current;
      const stageEl = stageRef.current;
      if (!allowPan || !current || !source || !stageEl) return;
      const rect = stageEl.getBoundingClientRect();
      const box = viewBoxOf(current, source.width, source.height, frameAspect);
      const dx = (capture.mirrored ? 1 : -1) * dxPx * (box.width / rect.width);
      const dy = -dyPx * (box.height / rect.height);
      update(panView(current, dx, dy, source.width, source.height, frameAspect));
    },
    [allowPan, source, frameAspect, capture.mirrored, update]
  );

  const minAllowedZoom = source && allowZoomOut ? minZoom(source.width, source.height, frameAspect) : 1;
  const maxAllowedZoom = allowZoomIn ? MAX_ZOOM : 1;

  const zoomTo = useCallback(
    (zoom: number, clientX?: number, clientY?: number) => {
      const current = viewRef.current;
      if (!current || !source) return;
      zoom = Math.max(minAllowedZoom, Math.min(maxAllowedZoom, zoom));
      let anchor = clientX !== undefined && clientY !== undefined ? toSourcePoint(clientX, clientY) : null;
      if (!anchor) {
        const box = viewBoxOf(current, source.width, source.height, frameAspect);
        anchor = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
      }
      update(zoomView(current, zoom, anchor, source.width, source.height, frameAspect));
    },
    [minAllowedZoom, maxAllowedZoom, source, frameAspect, toSourcePoint, update]
  );

  const onPointerDown = (event: React.PointerEvent<HTMLDivElement>) => {
    event.currentTarget.setPointerCapture(event.pointerId);
    pointers.current.set(event.pointerId, { x: event.clientX, y: event.clientY });
    if (pointers.current.size === 2 && viewRef.current) {
      const [a, b] = [...pointers.current.values()];
      pinchRef.current = { distance: Math.hypot(a.x - b.x, a.y - b.y) || 1, zoom: viewRef.current.zoom };
    }
  };

  const onPointerMove = (event: React.PointerEvent<HTMLDivElement>) => {
    const previous = pointers.current.get(event.pointerId);
    if (!previous) return;
    pointers.current.set(event.pointerId, { x: event.clientX, y: event.clientY });

    if (pointers.current.size === 1) {
      dragBy(event.clientX - previous.x, event.clientY - previous.y);
    } else if (pointers.current.size === 2 && pinchRef.current) {
      const [a, b] = [...pointers.current.values()];
      const distance = Math.hypot(a.x - b.x, a.y - b.y) || 1;
      zoomTo(pinchRef.current.zoom * (distance / pinchRef.current.distance), (a.x + b.x) / 2, (a.y + b.y) / 2);
    }
  };

  const onPointerEnd = (event: React.PointerEvent<HTMLDivElement>) => {
    pointers.current.delete(event.pointerId);
    pinchRef.current = null;
  };

  // The wheel listener is native because React's is passive and could not stop the page scrolling.
  useEffect(() => {
    const stageEl = stageRef.current;
    if (!stageEl) return;
    const onWheel = (event: WheelEvent) => {
      if (!allowZoomIn && !allowZoomOut) return;
      const current = viewRef.current;
      if (!current) return;
      event.preventDefault();
      zoomTo(current.zoom * Math.exp(-event.deltaY * 0.0015), event.clientX, event.clientY);
    };
    stageEl.addEventListener('wheel', onWheel, { passive: false });
    return () => stageEl.removeEventListener('wheel', onWheel);
  }, [allowZoomIn, allowZoomOut, zoomTo]);

  const onKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    const current = viewRef.current;
    if (!current) return;
    const step = Math.max(8, stage.width * KEY_STEP);

    switch (event.key) {
      case 'ArrowLeft':
        if (!allowPan) return;
        dragBy(-step, 0);
        break;
      case 'ArrowRight':
        if (!allowPan) return;
        dragBy(step, 0);
        break;
      case 'ArrowUp':
        if (!allowPan) return;
        dragBy(0, -step);
        break;
      case 'ArrowDown':
        if (!allowPan) return;
        dragBy(0, step);
        break;
      case '+':
      case '=':
        if (!allowZoomIn) return;
        zoomTo(current.zoom * KEY_ZOOM_FACTOR);
        break;
      case '-':
      case '_':
        if (!allowZoomOut) return;
        zoomTo(current.zoom / KEY_ZOOM_FACTOR);
        break;
      default:
        return;
    }
    event.preventDefault();
  };

  const finish = async () => {
    const current = viewRef.current;
    if (!source || !current || locked) return;
    setIsFinishing(true);
    try {
      const box = viewBoxOf(current, source.width, source.height, frameAspect);
      const size = capCanvasSize(box.width, box.height);
      const canvas = document.createElement('canvas');
      canvas.width = size.width;
      canvas.height = size.height;
      if (!renderReframe(canvas, source.image, source.width, source.height, box, { mirrored: capture.mirrored })) {
        throw new Error('Canvas not supported');
      }
      const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.95));
      if (!blob) throw new Error('Failed to encode the cropped image');
      await onDone({
        blob,
        dataUrl: await blobToDataUrl(blob),
        width: size.width,
        height: size.height,
        record: toReframeRecord(current, source.width, source.height, frameAspect, capture.mirrored),
      });
    } catch (error) {
      console.error('Error applying the crop:', error);
    } finally {
      setIsFinishing(false);
    }
  };

  const naturalLow = source ? minZoom(source.width, source.height, frameAspect) : 1;
  const low = allowZoomOut ? naturalLow : 1;
  const canShowEverything = allowZoomOut && source ? canShowEverythingFor(source.width, source.height, frameAspect) : false;
  const mode: ReframeMode = source && view ? modeOf(view, source.width, source.height, frameAspect) : 'fill';
  const zoomPercent = view ? Math.round(clampView(view, source?.width ?? 1, source?.height ?? 1, frameAspect).zoom * 100) : 100;
  const modeLabel = mode === 'fill' ? t('reframe.mode.fill') : mode === 'fit' ? t('reframe.mode.fit') : t('reframe.mode.custom');
  const hasAdjustmentOptions = allowZoomOut || allowZoomIn || allowPan;
  // Keyboard words only where there is a keyboard (finding U-24).
  const touchInstructions = [allowPan ? t('reframe.touch.pan') : '', allowZoomOut || allowZoomIn ? t('reframe.touch.zoom') : ''].filter(Boolean).join(' ');
  const instructions = touch && touchInstructions ? touchInstructions : allowPan && (allowZoomOut || allowZoomIn)
    ? t('reframe.instructions')
    : allowPan
      ? t('reframe.instructions.pan')
      : allowZoomOut || allowZoomIn
        ? t('reframe.instructions.zoom')
        : t('reframe.instructions.fixed');

  if (loadFailed) {
    return (
      <div className="flex h-full w-full flex-col items-center justify-center gap-4 p-6 text-center" role="alert">
        <p>{t('reframe.loadFailed')}</p>
        <Button type="button" size={buttonSize} radius="md" onClick={onRetake}>
          {labels?.retake ?? t('reframe.retake')}
        </Button>
      </div>
    );
  }

  return (
    <div className="reframe-shell flex h-full w-full flex-col">
      <div ref={wrapperRef} className="flex min-h-[9rem] min-w-0 flex-1 items-center justify-center p-4 [@media(max-height:700px)]:p-2">
        <div
          ref={stageRef}
          role="group"
          tabIndex={0}
          aria-label={t('reframe.stage.aria')}
          aria-describedby={hasAdjustmentOptions ? instructionsId : undefined}
          className="relative overflow-hidden"
          style={{ width: stage.width || undefined, height: stage.height || undefined, touchAction: 'none', cursor: allowPan ? 'grab' : 'default' }}
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={onPointerEnd}
          onPointerCancel={onPointerEnd}
          onKeyDown={onKeyDown}
        >
          <canvas ref={canvasRef} className="block h-full w-full" />
          {territories && territories.length > 0 && <FrameTerritories territories={territories} />}
        </div>
      </div>

      <div className="reframe-panel mx-auto flex w-full max-w-md flex-col gap-3 p-4 [@media(max-height:700px)]:gap-2 [@media(max-height:700px)]:py-2">
        {hasAdjustmentOptions ? (
        <div className="reframe-options flex flex-col gap-3 [@media(max-height:700px)]:gap-1" data-reframe-edit-controls>
        {allowZoomOut || allowZoomIn ? (
          <p className="text-center text-xs" role="status" aria-live="polite">
            {t('reframe.status', { percent: zoomPercent, mode: modeLabel })}
          </p>
        ) : null}

        {allowZoomOut || allowZoomIn ? <GdsSegmentedControl<ReframeMode>
          ariaLabel={t('reframe.fit.aria')}
          fullWidth
          value={mode}
          onChange={(next) => {
            if (!source) return;
            if (next === 'fill') update(defaultView(source.width, source.height));
            if (next === 'fit') update(fitView(source.width, source.height, frameAspect));
          }}
          options={[
            { value: 'fill', label: t('reframe.fit.fill') },
            ...(allowZoomOut ? [{ value: 'fit' as const, label: t('reframe.fit.all'), disabled: !canShowEverything }] : []),
            { value: 'custom', label: t('reframe.fit.custom'), disabled: true },
          ]}
        /> : null}

        {allowZoomOut || allowZoomIn ? (
          <GdsSlider
            label={t('reframe.zoom')}
            ariaLabel={t('reframe.zoom')}
            min={Math.round(low * 100)}
            max={(allowZoomIn ? MAX_ZOOM : 1) * 100}
            step={1}
            value={zoomPercent}
            onChange={(value) => zoomTo(value / 100)}
            disabled={!source}
          />
        ) : null}

        <p id={instructionsId} className="text-center text-xs">
          {instructions}
        </p>
        </div>
        ) : null}

        {children}

        <div className="reframe-actions flex items-center justify-between gap-2">
          <Button type="button" variant="light" size={buttonSize} radius="md" onClick={onRetake} disabled={locked}>
            {labels?.retake ?? t('reframe.retake')}
          </Button>
          {hasAdjustmentOptions ? <Button
            type="button"
            variant="light"
            size={buttonSize}
            radius="md"
            onClick={() => source && update(defaultView(source.width, source.height))}
            disabled={!source || locked}
          >
            {labels?.reset ?? t('reframe.reset')}
          </Button> : null}
          <Button type="button" size={buttonSize} radius="md" onClick={() => void finish()} disabled={!source || locked || continueBlocked} loading={locked}>
            {labels?.continue ?? t('reframe.continue')}
          </Button>
        </div>
        {busyLabel ? <p className="text-center text-sm" role="status" aria-live="polite">{busyLabel}</p> : null}
      </div>
    </div>
  );
}
