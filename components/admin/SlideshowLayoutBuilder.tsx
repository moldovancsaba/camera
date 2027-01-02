'use client';

/**
 * CardMass-style grid + area editor for slideshow layouts.
 */

import { useState, useMemo, useCallback, useEffect, useRef } from 'react';
import { useRouter } from 'next/navigation';
import { useGdsConfirm } from '@sovereignsquad/gds-core/client';
import InlineAlert from '@/components/gds/CameraInlineAlert';
import { Button } from '@/components/gds/PublicPrimitives';
import { gridTileAt } from '@/lib/slideshow/grid-tile';
import type { SlideshowLayoutArea } from '@/lib/db/schemas';
import {
  layoutGridCellUnits,
  layoutGridStageDimensions,
  type SlideshowLayoutCellAspect,
} from '@/lib/slideshow/viewport-scale';
import {
  layoutAlignmentFlexClasses,
  resolvedSafetyGradientColors,
  safetyGradientCss,
  type LayoutAlignHorizontal,
  type LayoutAlignVertical,
} from '@/lib/slideshow/layout-presentation';
import {
  SLIDESHOW_DEFAULT_BACKGROUND_ACCENT,
  SLIDESHOW_DEFAULT_BACKGROUND_PRIMARY,
  SLIDESHOW_LAYOUT_PRESET_COLORS,
} from '@/lib/gds/tokens/colors';

type TileId = string;

const uid = () =>
  globalThis.crypto?.randomUUID?.() ??
  `id-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;

const PRESET_COLORS = [...SLIDESHOW_LAYOUT_PRESET_COLORS];

function defaultAreas(rows: number, cols: number): SlideshowLayoutArea[] {
  const areas: SlideshowLayoutArea[] = [];
  let i = 0;
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      areas.push({
        id: uid(),
        label: `Cell ${r + 1}-${c + 1}`,
        tiles: [`${r}-${c}`],
        color: PRESET_COLORS[i % PRESET_COLORS.length],
        slideshowId: null,
        delayMs: 0,
        objectFit: 'contain',
      });
      i++;
    }
  }
  return areas;
}

interface SlideshowOpt {
  _id: string;
  slideshowId: string;
  name: string;
}

interface Props {
  layoutMongoId: string;
  eventMongoId: string;
  eventUuid: string;
  initialName: string;
  initialRows: number;
  initialCols: number;
  initialAreas: SlideshowLayoutArea[];
  initialBackground?: string;
  initialAlignVertical?: LayoutAlignVertical;
  initialAlignHorizontal?: LayoutAlignHorizontal;
  initialSafetyPrimaryColor?: string;
  initialSafetyAccentColor?: string;
  initialCellAspect?: SlideshowLayoutCellAspect;
}

export default function SlideshowLayoutBuilder({
  layoutMongoId,
  eventMongoId,
  eventUuid,
  initialName,
  initialRows,
  initialCols,
  initialAreas,
  initialBackground = '',
  initialAlignVertical = 'middle',
  initialAlignHorizontal = 'center',
  initialSafetyPrimaryColor = '',
  initialSafetyAccentColor = '',
  initialCellAspect = '16:9',
}: Props) {
  const router = useRouter();
  const [name, setName] = useState(initialName);
  const [rows, setRows] = useState(initialRows);
  const [cols, setCols] = useState(initialCols);
  const [areas, setAreas] = useState<SlideshowLayoutArea[]>(initialAreas);
  const [background, setBackground] = useState(initialBackground || '');
  const [alignVertical, setAlignVertical] = useState<LayoutAlignVertical>(
    initialAlignVertical === 'top' || initialAlignVertical === 'bottom'
      ? initialAlignVertical
      : 'middle'
  );
  const [alignHorizontal, setAlignHorizontal] =
    useState<LayoutAlignHorizontal>(
      initialAlignHorizontal === 'left' || initialAlignHorizontal === 'right'
        ? initialAlignHorizontal
        : 'center'
    );
  const [safetyPrimaryColor, setSafetyPrimaryColor] = useState(
    initialSafetyPrimaryColor || ''
  );
  const [safetyAccentColor, setSafetyAccentColor] = useState(
    initialSafetyAccentColor || ''
  );
  const [cellAspect, setCellAspect] = useState<SlideshowLayoutCellAspect>(
    initialCellAspect === '9:16' ? '9:16' : '16:9'
  );
  const [slideshows, setSlideshows] = useState<SlideshowOpt[]>([]);
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState<{ title: string; message: string; severity: 'success' | 'error' } | null>(null);
  const { confirmDestructive } = useGdsConfirm();
  const [selectedAreaId, setSelectedAreaId] = useState<string | null>(
    initialAreas[0]?.id ?? null
  );

  const [selection, setSelection] = useState<Set<TileId>>(new Set());
  const [isDragging, setIsDragging] = useState(false);
  const [dragAnchor, setDragAnchor] = useState<{ r: number; c: number } | null>(null);
  const [dragHover, setDragHover] = useState<{ r: number; c: number } | null>(null);
  const [newAreaLabel, setNewAreaLabel] = useState('');

  const wrapRef = useRef<HTMLDivElement>(null);
  /** Pixel size of the whole cols×rows block; cell shape matches public layout (cellAspect). */
  const [gridStage, setGridStage] = useState({ width: 0, height: 0 });

  useEffect(() => {
    (async () => {
      try {
        const res = await fetch(
          `/api/slideshows?eventId=${encodeURIComponent(eventUuid)}`
        );
        if (res.ok) {
          const data = await res.json();
          setSlideshows(data.slideshows || []);
        }
      } catch {
        /* ignore */
      }
    })();
  }, [eventUuid]);

  const tileId = useCallback((r: number, c: number) => `${r}-${c}`, []);

  const tileToArea = useMemo(() => {
    const m = new Map<TileId, SlideshowLayoutArea>();
    for (const a of areas) {
      for (const t of a.tiles) {
        m.set(t, a);
      }
    }
    return m;
  }, [areas]);

  const rectTiles = useCallback(
    (a: { r: number; c: number }, b: { r: number; c: number }) => {
      const r1 = Math.min(a.r, b.r);
      const r2 = Math.max(a.r, b.r);
      const c1 = Math.min(a.c, b.c);
      const c2 = Math.max(a.c, b.c);
      const out: TileId[] = [];
      for (let r = r1; r <= r2; r++) {
        for (let c = c1; c <= c2; c++) {
          out.push(tileId(r, c));
        }
      }
      return out;
    },
    [tileId]
  );

  const dragSet = useMemo(() => {
    if (!isDragging || !dragAnchor || !dragHover) return new Set<TileId>();
    return new Set(rectTiles(dragAnchor, dragHover));
  }, [isDragging, dragAnchor, dragHover, rectTiles]);

  useEffect(() => {
    function onUp() {
      if (!isDragging) return;
      setSelection((prev) => {
        const next = new Set(prev);
        for (const id of dragSet) {
          next.add(id);
        }
        return next;
      });
      setIsDragging(false);
      setDragAnchor(null);
      setDragHover(null);
    }
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
    return () => {
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
    };
  }, [isDragging, dragSet]);

  useEffect(() => {
    function recompute() {
      const el = wrapRef.current;
      if (!el || cols <= 0 || rows <= 0) return;
      const availW = el.clientWidth;
      const availH = el.clientHeight;
      const { width, height } = layoutGridStageDimensions(
        availW,
        availH,
        cols,
        rows,
        'fit',
        cellAspect
      );
      setGridStage({ width, height });
    }
    recompute();
    const ro = new ResizeObserver(recompute);
    if (wrapRef.current) ro.observe(wrapRef.current);
    window.addEventListener('resize', recompute);
    return () => {
      try {
        ro.disconnect();
      } catch {
        /* ignore */
      }
      window.removeEventListener('resize', recompute);
    };
  }, [rows, cols, cellAspect]);

  const commitSelectionAsArea = useCallback(() => {
    const tiles = Array.from(selection);
    const label = newAreaLabel.trim() || `Area ${areas.length + 1}`;
    if (tiles.length === 0) return;

    for (const t of tiles) {
      const [rs, cs] = t.split('-').map(Number);
      if (rs < 0 || rs >= rows || cs < 0 || cs >= cols) return;
    }

    setAreas((prev) => {
      let next = prev.map((a) => ({
        ...a,
        tiles: a.tiles.filter((t) => !selection.has(t)),
      }));
      next = next.filter((a) => a.tiles.length > 0);
      const color = PRESET_COLORS[next.length % PRESET_COLORS.length];
      const area: SlideshowLayoutArea = {
        id: uid(),
        label,
        tiles,
        color,
        slideshowId: null,
        delayMs: 0,
        objectFit: 'contain',
      };
      return [...next, area];
    });
    setSelection(new Set());
    setNewAreaLabel('');
  }, [selection, newAreaLabel, areas.length, rows, cols]);

  const removeArea = useCallback((id: string) => {
    setAreas((prev) => prev.filter((a) => a.id !== id));
    setSelectedAreaId((cur) => (cur === id ? null : cur));
  }, []);

  const applyGridReset = async () => {
    const r = Math.max(1, Math.min(24, rows));
    const c = Math.max(1, Math.min(24, cols));
    if (
      !(await confirmDestructive({
        title: `Set the grid to ${r}×${c}`,
        message: 'All regions become single cells again. The slideshows chosen for them are lost when you save.',
        targetName: name,
      }))
    ) {
      return;
    }
    setRows(r);
    setCols(c);
    setAreas(defaultAreas(r, c));
    setSelection(new Set());
    setSelectedAreaId(null);
  };

  const selectedArea = areas.find((a) => a.id === selectedAreaId) ?? null;

  const previewSafety = resolvedSafetyGradientColors(
    safetyPrimaryColor,
    safetyAccentColor
  );
  const previewAlignClass = layoutAlignmentFlexClasses(
    alignVertical,
    alignHorizontal
  );
  const { uw: cellUw, uh: cellUh } = layoutGridCellUnits(cellAspect);

  const updateSelectedArea = (patch: Partial<SlideshowLayoutArea>) => {
    if (!selectedAreaId) return;
    setAreas((prev) =>
      prev.map((a) => (a.id === selectedAreaId ? { ...a, ...patch } : a))
    );
  };

  const handleSave = async () => {
    setSaving(true);
    setNotice(null);
    try {
      const res = await fetch(`/api/slideshow-layouts?id=${layoutMongoId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name,
          rows,
          cols,
          areas,
          background,
          viewportScale: 'fit',
          alignVertical,
          alignHorizontal,
          safetyPrimaryColor,
          safetyAccentColor,
          cellAspect,
        }),
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        setNotice({ title: 'Not saved', message: typeof err.error === 'string' ? err.error : 'The layout could not be saved. Try again.', severity: 'error' });
        return;
      }
      setNotice({ title: 'Saved', message: 'The layout is saved.', severity: 'success' });
      router.refresh();
    } catch {
      setNotice({ title: 'Not saved', message: 'The layout could not be saved. Try again.', severity: 'error' });
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center gap-3 justify-between">
        <Button type="button" variant="default" onClick={() => router.push(`/admin/events/${eventMongoId}`)}>
          ← Back to event
        </Button>
        <Button type="button" onClick={handleSave} disabled={saving}>
          {saving ? 'Saving…' : 'Save layout'}
        </Button>
      </div>
      {notice ? <InlineAlert title={notice.title} message={notice.message} severity={notice.severity} /> : null}

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <div className="lg:col-span-2 space-y-4">
          <div className="flex flex-wrap gap-3 items-end">
            <label className="flex flex-col text-sm">
              <span>Layout name</span>
              <input
                value={name}
                onChange={(e) => setName(e.target.value)}
                className="border rounded px-2 py-1 min-w-[200px]"
              />
            </label>
            <label className="flex flex-col text-sm">
              <span>Rows</span>
              <input
                type="number"
                min={1}
                max={24}
                value={rows}
                onChange={(e) => setRows(Number(e.target.value) || 1)}
                className="border rounded px-2 py-1 w-20"
              />
            </label>
            <label className="flex flex-col text-sm">
              <span>Cols</span>
              <input
                type="number"
                min={1}
                max={24}
                value={cols}
                onChange={(e) => setCols(Number(e.target.value) || 1)}
                className="border rounded px-2 py-1 w-20"
              />
            </label>
            <label className="flex flex-col text-sm min-w-[140px]">
              <span>Cell shape</span>
              <select
                value={cellAspect}
                onChange={(e) => {
                  const v = e.target.value;
                  if (v === '16:9' || v === '9:16') setCellAspect(v);
                }}
                className="border rounded px-2 py-1"
              >
                <option value="16:9">16:9 (landscape)</option>
                <option value="9:16">9:16 (portrait)</option>
              </select>
            </label>
            <Button type="button" variant="default" onClick={() => void applyGridReset()}>
              Apply grid & reset cells
            </Button>
          </div>
          <p className="text-xs rounded-md px-2 py-1.5 border max-w-3xl">
            <strong className="font-semibold">Cell shape on the public page:</strong> each grid cell matches
            the selected <strong className="font-semibold">{cellAspect}</strong> stage (width:height{' '}
            {cellUw}:{cellUh}). The <strong className="font-semibold">whole videowall</strong> is then{' '}
            <strong className="font-semibold">
              (columns × {cellUw}) : (rows × {cellUh})
            </strong>{' '}
            (e.g. 3×1 with 9:16 cells → 27:16). Use <strong className="font-semibold">Photo scaling</strong>{' '}
            for Fit vs Fill of each slideshow inside a region only. The{' '}
            <strong className="font-semibold">whole videowall</strong> always scales to fit the browser (no
            cropping of the grid).
          </p>

          <div>
            <span className="block text-sm font-medium mb-2">
              Grid in browser
            </span>
            <p className="text-xs mb-2">
              The row×column grid is one rigid block (cells share edges). On the public page it{' '}
              <strong className="font-semibold">always</strong> scales so the <strong className="font-semibold">entire</strong> grid stays visible—no horizontal or vertical clipping (letterboxing margins when needed).
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 max-w-xl">
            <label className="flex flex-col text-sm gap-1">
              <span>
                Align vertical
              </span>
              <select
                value={alignVertical}
                onChange={(e) => {
                  const v = e.target.value;
                  if (v === 'top' || v === 'middle' || v === 'bottom') {
                    setAlignVertical(v);
                  }
                }}
                className="border rounded px-2 py-1"
              >
                <option value="top">Top</option>
                <option value="middle">Middle</option>
                <option value="bottom">Bottom</option>
              </select>
            </label>
            <label className="flex flex-col text-sm gap-1">
              <span>
                Align horizontal
              </span>
              <select
                value={alignHorizontal}
                onChange={(e) => {
                  const v = e.target.value;
                  if (v === 'left' || v === 'center' || v === 'right') {
                    setAlignHorizontal(v);
                  }
                }}
                className="border rounded px-2 py-1"
              >
                <option value="left">Left</option>
                <option value="center">Center</option>
                <option value="right">Right</option>
              </select>
            </label>
          </div>
          <p className="text-xs -mt-2 max-w-xl">
            Positions the videowall in the browser (same flex classes as the public page). Does not change
            scale-to-fit sizing — only where the block sits in the viewport.
          </p>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 max-w-xl">
            <label className="flex flex-col text-sm gap-1">
              <span>
                Safety gradient — primary (#RRGGBB)
              </span>
              <input
                type="text"
                placeholder={`Empty = default (${SLIDESHOW_DEFAULT_BACKGROUND_PRIMARY})`}
                value={safetyPrimaryColor}
                onChange={(e) => setSafetyPrimaryColor(e.target.value)}
                className="font-mono text-xs border rounded px-2 py-1"
              />
            </label>
            <label className="flex flex-col text-sm gap-1">
              <span>
                Safety gradient — accent (#RRGGBB)
              </span>
              <input
                type="text"
                placeholder={`Empty = default (${SLIDESHOW_DEFAULT_BACKGROUND_ACCENT})`}
                value={safetyAccentColor}
                onChange={(e) => setSafetyAccentColor(e.target.value)}
                className="font-mono text-xs border rounded px-2 py-1"
              />
            </label>
          </div>
          <p className="text-xs -mt-2 max-w-xl">
            Diagonal gradient behind the grid (letterbox). Optional outer CSS below stacks on top. Save
            accepts empty or #RRGGBB.
          </p>

          <p className="text-xs">
            Drag on the grid to select tiles, then name the region and commit. Each region maps to one
            slideshow. Tiles cannot overlap.
          </p>

          <div
            ref={wrapRef}
            className={`border rounded-lg p-2 overflow-hidden relative flex ${previewAlignClass}`}
            style={{ height: 'min(60vh, 520px)' }}
          >
            <div
              className="absolute inset-0 z-0 pointer-events-none rounded-[inherit]"
              style={{
                background: safetyGradientCss(
                  previewSafety.primary,
                  previewSafety.accent
                ),
              }}
              aria-hidden
            />
            {background.trim() ? (
              <>
                <style
                  dangerouslySetInnerHTML={{
                    __html: `.slideshow-layout-builder-root-bg { ${background.trim()} }`,
                  }}
                />
                <div
                  className="slideshow-layout-builder-root-bg absolute inset-0 z-[1] pointer-events-none rounded-[inherit]"
                  aria-hidden
                />
              </>
            ) : null}
            <div
              className="grid shrink-0 relative z-10"
              style={{
                width:
                  gridStage.width > 0 ? `${gridStage.width}px` : undefined,
                height:
                  gridStage.height > 0 ? `${gridStage.height}px` : undefined,
                gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))`,
                gridTemplateRows: `repeat(${rows}, minmax(0, 1fr))`,
                gap: 0,
                // A finger selects tiles here; the page scrolls everywhere around the grid.
                touchAction: 'none',
              }}
              onPointerDown={(e) => {
                if (e.button !== 0) return;
                const at = gridTileAt({ x: e.clientX, y: e.clientY }, e.currentTarget.getBoundingClientRect(), rows, cols);
                setIsDragging(true);
                setDragAnchor(at);
                setDragHover(at);
              }}
              onPointerMove={(e) => {
                if (!isDragging) return;
                const at = gridTileAt({ x: e.clientX, y: e.clientY }, e.currentTarget.getBoundingClientRect(), rows, cols);
                setDragHover((current) => (current && current.r === at.r && current.c === at.c ? current : at));
              }}
            >
              {Array.from({ length: rows * cols }, (_, i) => {
                const r = Math.floor(i / cols);
                const c = i % cols;
                const tid = tileId(r, c);
                const area = tileToArea.get(tid);
                const inDrag = dragSet.has(tid);
                const inSel = selection.has(tid);
                const bg = area?.color || 'var(--mantine-color-gray-7)';
                return (
                  <div
                    key={tid}
                    role="presentation"
                    className={`rounded-sm cursor-pointer border ${
                      selectedAreaId && area?.id === selectedAreaId
                        ? 'ring-2'
                        : ''
                    }`}
                    style={{
                      backgroundColor: bg,
                      opacity: inDrag || inSel ? 0.85 : 1,
                    }}
                    onClick={() => {
                      if (area) setSelectedAreaId(area.id);
                    }}
                  />
                );
              })}
            </div>
          </div>

          <div className="flex flex-wrap gap-2 items-end">
            <input
              placeholder="New region label"
              aria-label="New region label"
              value={newAreaLabel}
              onChange={(e) => setNewAreaLabel(e.target.value)}
              className="border rounded px-2 py-1 text-sm"
              style={{ flex: '1 1 200px' }}
            />
            <Button type="button" onClick={commitSelectionAsArea} disabled={selection.size === 0}>
              Create region from selection
            </Button>
            <Button type="button" variant="default" onClick={() => setSelection(new Set())}>
              Clear selection
            </Button>
          </div>

          <label className="flex flex-col gap-1 text-sm">
            <span>
              Outer background (CSS, background-* only)
            </span>
            <textarea
              value={background}
              onChange={(e) => setBackground(e.target.value)}
              rows={4}
              className="font-mono text-xs border rounded p-2"
            />
          </label>
        </div>

        <div className="space-y-4 border rounded-lg p-4">
          <h3 className="font-semibold">Regions</h3>
          <ul className="space-y-2 max-h-80 overflow-y-auto text-sm">
            {areas.map((a) => (
              <li key={a.id}>
                <button
                  type="button"
                  onClick={() => setSelectedAreaId(a.id)}
                  className={`w-full text-left px-2 py-1 rounded ${
                    selectedAreaId === a.id
                      ? 'ring-2'
                      : ''
                  }`}
                >
                  <span
                    className="inline-block w-3 h-3 rounded mr-2 align-middle"
                    style={{ backgroundColor: a.color || 'var(--mantine-color-gray-5)' }}
                  />
                  {a.label} ({a.tiles.length} tiles)
                </button>
              </li>
            ))}
          </ul>

          {selectedArea ? (
            <div className="space-y-3 pt-2 border-t">
              <div>
                <label className="text-sm" htmlFor="layout-region-label">Label</label>
                <input
                  id="layout-region-label"
                  value={selectedArea.label}
                  onChange={(e) => updateSelectedArea({ label: e.target.value })}
                  className="w-full border rounded px-2 py-1 text-sm"
                />
              </div>
              <div>
                <label className="text-sm" htmlFor="layout-region-slideshow">Slideshow</label>
                <select
                  id="layout-region-slideshow"
                  value={selectedArea.slideshowId || ''}
                  onChange={(e) =>
                    updateSelectedArea({
                      slideshowId: e.target.value || null,
                    })
                  }
                  className="w-full border rounded px-2 py-1 text-sm"
                >
                  <option value="">— None —</option>
                  {slideshows.map((s) => (
                    <option key={s.slideshowId} value={s.slideshowId}>
                      {s.name}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="text-sm" htmlFor="layout-region-delay">
                  Stagger delay (ms)
                </label>
                <input
                  id="layout-region-delay"
                  type="number"
                  min={0}
                  max={600000}
                  step={100}
                  value={selectedArea.delayMs}
                  onChange={(e) => {
                    const v = parseInt(e.target.value, 10);
                    const ms = Number.isFinite(v)
                      ? Math.max(0, Math.min(600_000, v))
                      : 0;
                    updateSelectedArea({ delayMs: ms });
                  }}
                  className="w-full border rounded px-2 py-1 text-sm"
                />
                <p className="text-xs mt-0.5">
                  Extra ms added to <strong className="font-semibold">each</strong> slide&apos;s display
                  time in this cell (hold = transition duration + this value). Use different values per
                  region to keep the same slideshow out of sync across tiles (0–600000 ms).
                </p>
              </div>
              <div>
                <label className="text-sm" htmlFor="layout-region-scaling">Photo scaling</label>
                <p className="text-xs mt-0.5 mb-1">
                  Controls how the <strong className="font-semibold">slideshow stage</strong> (aspect from
                  slideshow settings) fits <em>this tile</em>: Fit = whole stage visible; Fill = stage
                  scales to cover the tile (edges cropped).
                </p>
                <select
                  id="layout-region-scaling"
                  value={selectedArea.objectFit}
                  onChange={(e) =>
                    updateSelectedArea({
                      objectFit: e.target.value as 'contain' | 'cover',
                    })
                  }
                  className="w-full border rounded px-2 py-1 text-sm"
                >
                  <option value="contain">Fit tile (letterbox stage)</option>
                  <option value="cover">Fill tile (crop stage)</option>
                </select>
              </div>
              <Button type="button" variant="outline" color="red" onClick={() => removeArea(selectedArea.id)}>
                Remove region
              </Button>
            </div>
          ) : (
            <p className="text-sm">Select a region to edit.</p>
          )}
        </div>
      </div>
    </div>
  );
}
