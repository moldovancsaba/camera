/**
 * Event-Specific Capture Page
 * 
 * Public page for capturing photos at events
 * Full interactive capture flow with camera/upload support
 * 
 * Custom page flow system
 * - Sorted custom pages are read in their configured order.
 * - Pages before [Take Photo] are rendered before capture.
 * - [Take Photo] represents the capture step.
 * - Pages after [Take Photo] are rendered after the upload, except the frame and message choice, which is asked for this photo before it (lib/capture/split-pages.ts).
 * - The browser's Back goes one place back inside the journey (lib/capture/journey-back.ts).
 * - Collects user data (name/email) and consents before or after capture based on configured order.
 */

'use client';

import { Fragment, type CSSProperties, type ReactNode, useState, useEffect, use, useCallback, useMemo, useRef } from 'react';
import Image from 'next/image';
import { Button, Checkbox } from '@mantine/core';
import CameraCapture from '@/components/camera/CameraCapture';
import AppShellLock from '@/components/capture/AppShellLock';
import { phasePageLock } from '@/lib/capture/page-lock';
import { splitCustomPages } from '@/lib/capture/split-pages';
import { useJourneyBack } from '@/lib/capture/journey-back';
import { clearCaptureNotices, notifyCapture } from '@/components/capture/notify';
import ShareOverlay from '@/components/capture/ShareOverlay';
import ProcessingOverlay from '@/components/capture/ProcessingOverlay';
import PendingPhotoPreview from '@/components/capture/PendingPhotoPreview';
import TourOverlay from '@/components/tour/TourOverlay';
import TourReplayButton from '@/components/tour/TourReplayButton';
import { useTourController } from '@/lib/tour/useTourController';
import {
  getCaptureSelectFrameSteps,
  getCapturePhotoSteps,
  getCapturePreviewSteps,
} from '@/lib/tour/config/captureTourSteps';
import WhoAreYouPage, { type WhoAreYouPageData } from '@/components/capture/WhoAreYouPage';
import AcceptPage, { type AcceptPageData } from '@/components/capture/AcceptPage';
import { consentCheckboxes, consentRecords, shownCheckboxes } from '@/lib/events/consent';
import { acceptanceOnLogin, acceptanceSentence, sentenceText } from '@/lib/events/acceptance';
import { welcomeScreenImage, welcomeScreenOf } from '@/lib/events/welcome-screen-url';
import { forgetConsents, recallConsents, rememberConsents } from '@/lib/capture/consent-memory';
import { forgetCaptureSelection, recallCaptureSelection, rememberCaptureSelection } from '@/lib/capture/selection-memory';
import { appendSubmissionConsents } from '@/lib/capture/submit-consents';
import { newCaptureId, uploadOriginalOnce } from '@/lib/capture/original-upload';
import { captureSecretFor, newCaptureSecret, readCaptureResume, writeCaptureResume } from '@/lib/capture/resume';
import { approvalTexts } from '@/lib/events/page-texts';
import { useT, useUiTexts } from '@/components/i18n/UiLanguageProvider';
import { translate, type MessageKey, type MessageValues, type UiLanguage } from '@/lib/i18n';
import { errorText } from '@/lib/i18n/errors';
import { adminJourneyPublicationText } from '@/lib/i18n/admin-journey-publication';
import CTAPage, { type CTAPageData } from '@/components/capture/CTAPage';
import RestartPage from '@/components/capture/RestartPage';
import WelcomePage from '@/components/capture/WelcomePage';
import { type CustomPage, type FrameMessageSelectionDisplay } from '@/lib/db/schemas';
import { canonicalPublicOrigin } from '@/lib/site-hosts';
import { loadImageAspectRatio } from '@/lib/camera/frame-preview-aspect';
import ReframeStep, { type ReframeResult } from '@/components/camera/ReframeStep';
import { type FullFrameCapture } from '@/lib/camera/frame-capture';
import { frameSilhouette } from '@/lib/frame/silhouette';
import { frameWithSelectionDisplay, pickVariant, territoriesOf, type CaptureFrame, type CaptureVariant, type Territory } from '@/lib/frame/capture';
import { NO_CHOICE, chooseLayout, drawOwnFrame, drawVariant, fitting, layoutIdOf, layoutsToChoose, messagesToChoose, nextStep, variantKeyOf, type Choice } from '@/lib/frame/choose';
import { storedFrameSelection } from '@/lib/frame/selection';
import FrameMessageSelectionPage from '@/components/capture/FrameMessageSelectionPage';
import { DEFAULT_FRAME_MESSAGE_SELECTION_PAGE_ID, withFrameMessageSelectionPage } from '@/lib/events/default-pages';
import { darkAreaUrl } from '@/lib/frame/dark-area';
import SystemCameraCapture from '@/components/camera/SystemCameraCapture';
import { PREVIEW_PANEL_CLASS, PREVIEW_PICTURE_CLASS, PREVIEW_ROW_CLASS } from '@/components/capture/preview-layout';
import { captureOverride, chooseCaptureMethod, hasStillCapture, type CaptureMethod } from '@/lib/camera/still-capture';
import { viewsOverride } from '@/lib/camera/view';
import { captureSettingsOf, type CameraMode } from '@/lib/camera/mode';
import { pickRandom } from '@/lib/slots/resolve';
import { detectTouchPrimaryDevice } from '@/lib/camera/constraints';
import { journey } from '@/lib/journey/client';
import { useJourneyRecorder } from '@/lib/journey/useJourneyRecorder';
import { upload as uploadBlobFromClient } from '@vercel/blob/client';
import { ORIGINAL_UPLOAD_ENDPOINT, TEMPORARY_CAPTURE_DELETE_ENDPOINT } from '@/lib/submissions/original-image';
import type { ReframeRecord } from '@/lib/camera/reframe';
import type { GuestFieldsOnly } from '@/lib/events/guest-payload';
import {
  CAMERA_DEFAULT_BRAND_BORDER_COLOR,
  CAMERA_DEFAULT_BRAND_COLOR,
} from '@/lib/gds/tokens/colors';
import {
  normalizeEventButtonSize,
  type EventButtonSize,
} from '@/lib/events/visual-settings';

interface Frame {
  frameId: string;
  name: string;
  imageUrl: string;
  width: number;
  height: number;
  /** Set when this is the image of the generated default frame picked for one shutter press (camera#236). */
  generated?: { index: number | null; message: string | null; territories: Territory[] };
  tileStyle?: { imageUrl?: string; color?: string };
}

/** Every field the page reads from the event is in GUEST_EVENT_FIELDS (lib/events/guest-payload.ts): a new one must be added there too. */
type EventData = GuestFieldsOnly<EventFields>;

interface EventFields {
  eventId: string;
  name: string;
  partnerId: string | null;
  partnerName: string | null;
  eventDate: string | null;
  journeyTest?: { name: string };
  location: string | null;
  customPages: CustomPage[];  // Custom page flow
  journeyContext?: { defaultOrders?: Record<string, number> };
  tourEnabled?: boolean; // The guided tour is off unless the event turns it on (camera#356)
  acceptanceOnWhoAreYou?: boolean; // The consent page is one checkbox on the Who-are-you page (issue 523)
  logoUrl?: string;  // Optional event logo URL
  showLogo: boolean;  // Whether to display logo on pages
  brandColor?: string;  // Primary brand color (hex)
  brandBorderColor?: string;  // Border/accent color (hex)
  visualSettings?: {
    buttonSize?: EventButtonSize;
  };
  frames?: EventFrameAssignment[];
  /** The generated default frame, present only while the event has no active frame of its own (camera#236). */
  generatedFrame?: CaptureFrame | null;
  /** Photo vetting is required (camera#263): the photo waits for approval, and the real frame is never shown before it. */
  photoVettingRequired?: boolean;
  /** The picture of the giant screen drawn from the event's default slideshow (issue 327): shown on a welcome page that has no picture of its own. */
  welcomeScreen?: { url: string };
  /** The event sends the welcome e-mail (epic 463): the page tells the server who registered, and only then. */
  welcomeEmailEnabled?: boolean;
  /** The event asks for the user's own permission to show the photo in the public gallery (issue 554, lib/events/gallery-consent.ts): its own choice, else its partner's, else not. */
  effectiveGalleryConsent?: boolean;
  /** The permission must be ticked before the photo can be saved (issue 558, lib/events/checkbox-settings.ts); the server refuses a save without it. */
  effectiveGalleryRequired?: boolean;
  /** The acceptance sentence on the Who-are-you page must be ticked (the standard) or may stay unticked (issue 558). */
  effectiveAcceptanceRequired?: boolean;
  /** How the photo is taken (issue 547, lib/camera/mode.ts): the event's own choice, else its partner's, else the standard. */
  effectiveCameraMode?: CameraMode;
  /** How users get the layout and the message (epic 444): the editor's setting; the page reads it through `generatedFrame.selection`, and for the event's own frames from here. */
  frameSelection?: unknown;
  /** Pages-editor override for whether the guest gets the frame/message choice step. */
  frameMessageSelectionDisplay?: FrameMessageSelectionDisplay;
  frameSelectionTiles?: Record<string, { imageUrl?: string; color?: string }>;
}

interface EventFrameAssignment {
  frameId: string;
  isActive: boolean;
  /** The library item behind the assignment, as the event data carries it (null when the item no longer exists). */
  frameDetails?: { frameId: string; name?: string; imageUrl?: string; width?: number; height?: number; isActive?: boolean; createdAt?: string; hasMessageArea?: boolean } | null;
}

interface EventLogo {
  imageUrl: string;
  isActive: boolean;
}

interface EventLogosResponse {
  data?: {
    logos?: Record<string, EventLogo[]>;
  };
  logos?: Record<string, EventLogo[]>;
}

// Collected data from custom pages
interface CollectedData {
  userInfo?: WhoAreYouPageData;
  consents: Array<{
    pageId: string;
    pageType: 'accept' | 'cta';
    checkboxText: string;
    kind?: 'terms' | 'cookies' | 'privacy' | 'marketing';
    linkUrl?: string;
    accepted: boolean;
    acceptedAt: string;
    shownText?: string;
    required?: false;
  }>;
}

interface SubmissionEmailMetadata {
  emailSent?: boolean;
  emailSentAt?: string | null;
  emailRecipient?: string | null;
  emailProvider?: string | null;
  emailMessageId?: string | null;
  emailSkipReason?: string | null;
  emailFailedAt?: string | null;
  emailError?: string | null;
}


function getErrorMessage(error: unknown, language: UiLanguage): string {
  return error instanceof Error ? error.message : translate(language, 'flow.unexpectedError');
}

function buildEmailDeliveryNotice(metadata: SubmissionEmailMetadata | null | undefined, language: UiLanguage): string {
  const t = (key: MessageKey, values?: MessageValues) => translate(language, key, values);
  if (!metadata) {
    return '';
  }
  if (metadata.emailSent) {
    return t('flow.email.sent', { recipient: metadata.emailRecipient || t('flow.email.recipientFallback') });
  }
  if (metadata.emailSkipReason === 'missing_recipient') {
    return t('flow.email.missingRecipient');
  }
  // Why an e-mail was not sent (a setting, a provider's answer) is the editor's matter, not the user's: the photo is saved all the same.
  return '';
}

/** A picture ready to draw; a server that never answers counts as a failure after ten seconds. */
function loadPicture(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const image = new window.Image();
    const timer = window.setTimeout(() => reject(new Error('The picture did not load in time')), 10_000);
    image.crossOrigin = 'anonymous';
    image.onload = () => {
      window.clearTimeout(timer);
      resolve(image);
    };
    image.onerror = () => {
      window.clearTimeout(timer);
      reject(new Error('The picture could not be loaded'));
    };
    image.src = url;
  });
}

/** The generated default frame's image for one shutter press, in the shape the composite step already uses. */
function variantFrame(variant: CaptureVariant): Frame {
  return {
    frameId: '',
    name: 'Default event frame',
    imageUrl: variant.imageUrl,
    width: variant.width,
    height: variant.height,
    generated: { index: variant.index, message: variant.message, territories: territoriesOf(variant) },
  };
}

export default function EventCapturePage({
  params,
}: {
  params: Promise<{ eventId: string }>;
}) {
  const { eventId } = use(params);
  const { t, own, language } = useT();
  const uiTexts = useUiTexts();
  
  const [event, setEvent] = useState<EventData | null>(null);
  const [endingJourneyTest, setEndingJourneyTest] = useState(false);
  const [journeyTestError, setJourneyTestError] = useState<string | null>(null);
  const [sourceLinkSlug, setSourceLinkSlug] = useState<string | null>(null);
  const [loadingLogoUrl, setLoadingLogoUrl] = useState<string | null>(null);
  const [onboardingLogoUrl, setOnboardingLogoUrl] = useState<string | null>(null);
  const [frames, setFrames] = useState<Frame[]>([]);
  const [selectedFrame, setSelectedFrame] = useState<Frame | null>(null);
  // When the event explicitly opted in and has no active frame of its own (camera#236), the guest never sees a picker;
  // each shutter press takes a random variant (never the one before) and the live view and reframe show territories.
  const [generatedFrame, setGeneratedFrame] = useState<CaptureFrame | null>(null);
  const lastVariantIndex = useRef<number | null>(null);
  // Under the editor's setting (epic 444): what the user chose so far, and the image or frame of the last photo, so a new draw is never the same twice in a row.
  const [choice, setChoice] = useState<Choice>(NO_CHOICE);
  const lastDrawKey = useRef<string | null>(null);
  // One draw per visit for the random pick of the logo: the same draw in every place, so a user sees the same logo throughout (camera#419).
  const logoDraw = useRef<number | null>(null);
  const [capturedImage, setCapturedImage] = useState<string | null>(null);
  // The whole photo at the camera's full size stays in browser memory for reframing; Continue uploads the framed result through POST /api/submissions.
  const [capturedOriginal, setCapturedOriginal] = useState<FullFrameCapture | null>(null);
  const [storedOriginal, setStoredOriginal] = useState<{ url: string; width: number; height: number; reframe: ReframeRecord } | null>(null);
  const originalCaptureIdRef = useRef<string | null>(null);
  // The capture secret (P0-30): made with the capture id, sent with the photo and with every later call about it, and kept with the
  // saved-photo reference in session storage across the sign-in redirect. `savedCapture` keeps the saved photo's secret in memory too,
  // for a browser that blocks session storage. Only the server's hash of it is stored; it never goes into a URL or a log.
  const captureSecretRef = useRef<string | null>(null);
  const [savedCapture, setSavedCapture] = useState<{ submissionId: string; captureSecret: string } | null>(null);
  const [confirmedReframe, setConfirmedReframe] = useState<ReframeRecord | null>(null);
  // How the photo is taken in this environment (camera#257): the device's own camera on every touch device, a real still or
  // the video frame on a desktop webcam. Known after mount.
  const [captureMethod, setCaptureMethod] = useState<CaptureMethod | null>(null);
  // The way the photo is taken (issue 547): the event's camera mode (its own, else its partner's, else automatic), and `?views=1` or `?capture=` on the address over it, to try a way on one phone.
  // `captureViews` is the live view with the portrait or landscape and wide or tight choices (issue 525) instead of the device's own camera app.
  const [captureViews, setCaptureViews] = useState(false);
  const cameraMode = event?.effectiveCameraMode;
  useEffect(() => {
    const settings = captureSettingsOf(cameraMode);
    const views = viewsOverride(window.location.search) || settings.views;
    setCaptureViews(views);
    setCaptureMethod(
      chooseCaptureMethod({ touchPrimary: detectTouchPrimaryDevice(), stillCapture: hasStillCapture(), override: captureOverride(window.location.search) ?? settings.override, views })
    );
  }, [cameraMode]);
  const [compositeImage, setCompositeImage] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [isProcessing, setIsProcessing] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [shareUrl, setShareUrl] = useState<string | null>(null);
  // The optional, unticked checkbox of an event that asks for the permission to show the photo in the public gallery (issue 554): ticked only by the user, for this photo only.
  const [galleryTick, setGalleryTick] = useState(false);
  const asksGallery = event?.effectiveGalleryConsent === true;
  // The permission is required when the event chose so (issue 558): Continue on the photo step waits for the tick, and the server refuses a save without it.
  const galleryRequired = asksGallery && event?.effectiveGalleryRequired === true;
  // Photo vetting (camera#265): the photo is saved and waits for approval. No share link exists yet.
  const [pendingApproval, setPendingApproval] = useState(false);
  // An own frame as a 50% black silhouette, shown instead of the real frame while the photo of a vetted event waits.
  const [silhouetteUrl, setSilhouetteUrl] = useState<string | null>(null);
  const [step, setStep] = useState<'select-frame' | 'select-layout' | 'select-message' | 'capture-photo' | 'reframe' | 'preview'>('select-frame');
  const [imageDimensions, setImageDimensions] = useState<{ width: number; height: number } | null>(null);
  /** Intrinsic frame bitmap aspect (w/h); preview matches composite via `previewAspectWidthOverHeight`. */
  const [frameIntrinsicAspect, setFrameIntrinsicAspect] = useState<number | null>(null);
  const [savedSubmissionId, setSavedSubmissionId] = useState<string | null>(null);
  /** The key that goes with the saved photo's id in a thank-you page's link. */
  const [savedLookup, setSavedLookup] = useState<{ submissionId: string; key: string } | null>(null);
  const [isFinalizingSubmission, setIsFinalizingSubmission] = useState(false);
  const [hasFinalizedSubmissionEmail, setHasFinalizedSubmissionEmail] = useState(false);

  // Custom page flow state
  const [customPages, setCustomPages] = useState<CustomPage[]>([]);
  const [currentPageIndex, setCurrentPageIndex] = useState(0);
  const [collectedData, setCollectedData] = useState<CollectedData>({ consents: [] });
  const [flowPhase, setFlowPhase] = useState<'onboarding' | 'presubmit' | 'capture' | 'thankyou'>('onboarding');
  const [resumePending, setResumePending] = useState(false);
  const nextPhotoRef = useRef<() => void>(() => undefined);
  // The name and e-mail of a signed-in account (finding U-27), offered on the Who-are-you page; and what was typed there so far, so Back never loses it.
  const [account, setAccount] = useState<WhoAreYouPageData | null>(null);
  const [typedContact, setTypedContact] = useState<WhoAreYouPageData | null>(null);
  // The frame of this photo could not be loaded: the photo is sent without it, and the user has been told.
  const frameLeftOut = useRef(false);
  const resumeHandled = useRef(false);
  // Continue on the reframe screen saves the photo (camera#344): true from that press until the save starts, so nothing else is asked in between.
  const [saveRequested, setSaveRequested] = useState(false);
  /** One more at every Continue: the same photo sent again after a failed save is the same text, and alone would not start the work again. */
  const [confirmRun, setConfirmRun] = useState(0);
  // The pages before the preview were already shown after upload: retrying the stored photo or taking the next photo does not ask again; a restart does.
  const [presubmitDone, setPresubmitDone] = useState(false);

  useEffect(() => {
    try {
      const source = new URLSearchParams(window.location.search).get('source');
      if (source && /^[a-z0-9-]{1,32}$/.test(source)) setSourceLinkSlug(source);
    } catch {
      // Attribution is optional and must never affect capture.
    }
  }, []);
  useEffect(() => {
    fetch('/api/auth/session')
      .then((response) => response.json())
      .then((session) => {
        if (session?.authenticated && session.user) setAccount({ name: session.user.name || '', email: session.user.email || '' });
      })
      .catch(() => undefined);
  }, []);
  const captureSubmissionResumeKey = `camera:capture-submission-resume:${eventId}`;
  const vetted = event?.photoVettingRequired === true;

  const prepareCaptureForSocialLogin = useCallback(async (): Promise<boolean> => {
    if (flowPhase !== 'presubmit') return false;
    try {
      const saved = JSON.parse(window.sessionStorage.getItem(captureSubmissionResumeKey) || 'null') as { eventId?: unknown; submissionId?: unknown } | null;
      if (saved?.eventId === eventId && typeof saved.submissionId === 'string' && /^[a-f\d]{24}$/i.test(saved.submissionId)) return true;
    } catch {
      return false;
    }
    return false;
  }, [flowPhase, eventId, captureSubmissionResumeKey]);
  
  // With the acceptance on the Who-are-you page (issue 523) the consent page is not a step of its own: its checkboxes are shown there as one (lib/events/acceptance.ts).
  const { pages: journeyPages, acceptPage: acceptanceBox } = acceptanceOnLogin(customPages, event?.acceptanceOnWhoAreYou === true);
  const { onboardingPages, presubmitPages, thankYouPages, takePhotoPage, choiceAfterPhoto, nextPhotoAfterPages } = splitCustomPages(journeyPages);
  const frameMessagePageBeforePhoto = onboardingPages.some((page) => page.pageId === DEFAULT_FRAME_MESSAGE_SELECTION_PAGE_ID);

  // Get take-photo page config for button texts and messages
  const configuredTakePhotoPage = takePhotoPage;
  const hasAnyOnboardingPages = onboardingPages.length > 0;
  const hasAnyThankYouPages = thankYouPages.length > 0;

  // Every default text comes from the dictionary of the event's language; a text the editor wrote on the selfie-taking page wins, and a stored
  // English default (the page editor saved the defaults as if they were its own) counts as not set in another language (camera#352).
  const takePhotoConfig = configuredTakePhotoPage?.config;
  const shareNextButtonText = own('flow.next', takePhotoConfig?.shareNextButtonText);
  const successMessage = own('flow.success', takePhotoConfig?.successMessage);
  const showSharePage = takePhotoConfig?.showSharePage !== false;
  const skipShareMessage = own('flow.skipShare', takePhotoConfig?.skipShareMessage);
  // Photo vetting (camera#265): what the user reads while the photo waits for approval; the selfie-taking page can replace each text (camera#333).
  const {
    previewNotice: pendingPreviewNotice,
    savedMessage: pendingSavedMessage,
    savedMessageIsOwn: pendingSavedMessageIsOwn,
    title: pendingTitle,
    waitingMessage: pendingWaitingMessage,
    showWaitingPage: showApprovalWaitingPage,
  } = approvalTexts(takePhotoConfig, language, uiTexts);
  // That the photo was sent is always said first. The standard sentence promises an e-mail, so it is used only when there is an address to send it to (finding U-04).
  const hasEmail = Boolean(typedContact?.email || collectedData.userInfo?.email || account?.email);
  const sentAndWaiting = `${t('approval.sent')} ${!hasEmail && pendingWaitingMessage === t('approval.waiting') ? t('approval.waitingNoEmail') : pendingWaitingMessage}`;
  const cameraPromptTitle = own('camera.ready.title', takePhotoConfig?.cameraPromptTitle);
  const storedCameraPromptDescription = takePhotoConfig?.cameraPromptDescription?.trim();
  const cameraPromptDescriptionIsDefault = !storedCameraPromptDescription || [
    'Click to start your camera and take a photo',
    'Opens your camera and takes the photo at the best quality. You can move and zoom it afterwards.',
    'Kattints a kamera indításához és a fotó elkészítéséhez',
    'Megnyitja a kamerádat, és a lehető legjobb minőségben készíti el a fotót. Utána mozgathatod és nagyíthatod.',
    'Start the camera and take your photo to continue.',
    'Indítsd el a kamerát, és készíts fotót a folytatáshoz.',
  ].includes(storedCameraPromptDescription ?? '');
  const cameraPromptDescription =
    cameraPromptDescriptionIsDefault
      ? own(captureMethod === 'system' ? 'camera.prompt.device' : 'camera.prompt.desktop', undefined)
      : storedCameraPromptDescription;
  const errorFrameMessage = own('flow.errorFrame', takePhotoConfig?.errorFrameMessage);
  const errorSaveMessage = own('flow.errorSave', takePhotoConfig?.errorSaveMessage);
  const linkCopiedMessage = own('flow.linkCopied', takePhotoConfig?.linkCopiedMessage);
  const copyErrorMessage = own('flow.copyError', takePhotoConfig?.copyErrorMessage);
  const saveFirstMessage = own('flow.saveFirst', takePhotoConfig?.saveFirstMessage);
  const shareScreenTitle = own('share.title', takePhotoConfig?.shareScreenTitle);
  const shareCopyLinkButtonText = own('share.copy', takePhotoConfig?.shareCopyLinkButtonText);
  const shareViewPhotoButtonText = own('share.view', takePhotoConfig?.shareViewPhotoButtonText);
  const shareSuggestedMessageLabel = own('flow.shareSuggested', takePhotoConfig?.shareSuggestedMessageLabel);
  const shareSocialCaptionTemplateRaw = takePhotoConfig?.shareSocialCaptionTemplate?.trim();
  const shareCaptionForSocial = shareSocialCaptionTemplateRaw
    ? shareSocialCaptionTemplateRaw.replace(
        /\{event\}/gi,
        () => event?.name?.trim() || ''
      )
    : event?.name?.trim()
      ? t('flow.shareCaption.event', { event: event.name.trim() })
      : t('flow.shareCaption.plain');
  const eventButtonSize = normalizeEventButtonSize(event?.visualSettings?.buttonSize);

  // The anonymous journey recording (issue 521, phase 2, docs/JOURNEY_RECORDING.md): the hook reads where the user is and records the steps. It starts nothing unless the event answer said the
  // recording is on (the owner's kill switch), it never waits and never throws, and it cannot change what this page does.
  const [journeyOn, setJourneyOn] = useState(false);
  useJourneyRecorder({
    enabled: !isLoading && journeyOn,
    eventId,
    flowPhase,
    pageType: flowPhase === 'capture' ? null : (flowPhase === 'onboarding' ? onboardingPages : flowPhase === 'presubmit' ? presubmitPages : thankYouPages)[currentPageIndex]?.pageType ?? null,
    step,
    acceptanceBox: Boolean(acceptanceBox),
    consentGiven: collectedData.consents.some((consent) => consent.pageType === 'accept'),
    captureMethod,
    saved: Boolean(savedSubmissionId),
  });

  // The guided tour is off by design; only an event that turns it on gets it (camera#356).
  const tourEnabled = event?.tourEnabled === true;
  const selectFrameTour = useTourController('capture:select-frame:v1', getCaptureSelectFrameSteps(language), {
    autoStart: tourEnabled && step === 'select-frame',
  });
  const photoTour = useTourController(
    'capture:photo:v1',
    getCapturePhotoSteps({ method: captureMethod, language }),
    { autoStart: tourEnabled && step === 'capture-photo' }
  );
  const previewTour = useTourController('capture:preview:v1', getCapturePreviewSteps(language), {
    autoStart: tourEnabled && step === 'preview' && !!shareUrl && showSharePage,
  });

  // OAuth / SSO sign-in failed (callback redirected here with ?error=&message=)
  useEffect(() => {
    const urlParams = new URLSearchParams(window.location.search);
    const err = urlParams.get('error');
    if (!err) return;

    // In our own words: the address may carry anything (finding U-05).
    console.warn('Sign-in did not complete:', err);
    notifyCapture('error', t('flow.signin.failed'), { sticky: true });

    urlParams.delete('error');
    urlParams.delete('message');
    const qs = urlParams.toString();
    window.history.replaceState(
      {},
      '',
      qs ? `${window.location.pathname}?${qs}` : window.location.pathname
    );
  }, [t]);

  // Fetch event and frames
  useEffect(() => {
    async function fetchData() {
      try {
        // Check if we're resuming from SSO - if so, don't reset flow state
        const urlParams = new URLSearchParams(window.location.search);
        const isResume = urlParams.get('resume') === 'true';
        setResumePending(isResume && urlParams.has('page'));
        
      // As a guest: a vetted event with no "who are you" page before the photo gets the default one first (camera#264).
      const response = await fetch(`/api/events/${eventId}?audience=guest`);
        if (!response.ok) throw new Error('Event not found');
        
        const data = await response.json();
        // apiSuccess wraps in { success: true, data: { event: {...} } }
        const eventData = data.data?.event || data.event;  // Support both structures
        
        if (!eventData) throw new Error('Event data not found');
        
        // MongoDB returns _id (string) and eventId (UUID)
        // We use _id for the URL but event has both fields
        setEvent({
          eventId: eventData.eventId || eventData._id,  // fallback to _id if eventId missing
          name: eventData.name,
          partnerId: eventData.partnerId || null,
          partnerName: eventData.partnerName || null,
          eventDate: eventData.eventDate || null,
          journeyTest: eventData.journeyTest ?? undefined,
          location: eventData.location || null,
          customPages: eventData.customPages || [],
          tourEnabled: eventData.tourEnabled === true,
          acceptanceOnWhoAreYou: eventData.acceptanceOnWhoAreYou === true,
          // The picture drawn from the default slideshow: a welcome page without a picture of its own shows it (it was never copied here before, so such a page showed no giant screen).
          welcomeScreen: welcomeScreenOf(eventData),
          logoUrl: eventData.logoUrl,
          showLogo: eventData.showLogo || false,
          brandColor: eventData.brandColor,
          brandBorderColor: eventData.brandBorderColor,
          visualSettings: {
            buttonSize: normalizeEventButtonSize(eventData.visualSettings?.buttonSize),
          },
          generatedFrame: eventData.generatedFrame ?? null,
          frameSelection: eventData.frameSelection ?? null,
          frameMessageSelectionDisplay: eventData.frameMessageSelectionDisplay ?? 'automatic',
          welcomeEmailEnabled: eventData.welcomeEmailEnabled === true,
          photoVettingRequired: eventData.photoVettingRequired === true,
          effectiveCameraMode: eventData.effectiveCameraMode,
          effectiveGalleryConsent: eventData.effectiveGalleryConsent === true,
          effectiveGalleryRequired: eventData.effectiveGalleryRequired === true,
          effectiveAcceptanceRequired: eventData.effectiveAcceptanceRequired !== false,
        });
        
        // The owner's kill switch of the journey recording (issue 521, phase 2): the page records nothing unless the answer says true.
        setJourneyOn(eventData.journeyRecording === true);

        // Fetch logos for loading-capture and onboarding-thankyou scenarios
        try {
          const logoResponse = await fetch(`/api/events/${eventId}/logos`);
          if (logoResponse.ok) {
            const logoData: EventLogosResponse = await logoResponse.json();
            
            // Loading logo
            const loadingLogos = logoData.data?.logos?.['loading-capture'] || logoData.logos?.['loading-capture'] || [];
            // One logo is used as it is; several are picked at random, once per visit (the same draw for every place, so the user sees the same one throughout).
            if (logoDraw.current === null) logoDraw.current = Math.random();
            const draw = logoDraw.current;
            const activeLoadingLogo = pickRandom(loadingLogos.filter((logo) => logo.isActive), () => draw);
            if (activeLoadingLogo) {
              setLoadingLogoUrl(activeLoadingLogo.imageUrl);
            }
            
            // Onboarding/thank you logo
            const onboardingLogos = logoData.data?.logos?.['onboarding-thankyou'] || logoData.logos?.['onboarding-thankyou'] || [];
            const activeOnboardingLogo = pickRandom(onboardingLogos.filter((logo) => logo.isActive), () => draw);
            if (activeOnboardingLogo) {
              setOnboardingLogoUrl(activeOnboardingLogo.imageUrl);
            }
          }
        } catch (err) {
          console.warn('Failed to fetch logos:', err);
        }
        
        // Set up the custom page flow
        const pages = withFrameMessageSelectionPage(
          (eventData.customPages || []).filter((p: CustomPage) => p.isActive),
          eventData.journeyContext?.defaultOrders,
        );
        const hasOrderedFrameMessagePage = pages.some((page) => page.pageId === DEFAULT_FRAME_MESSAGE_SELECTION_PAGE_ID);
        if (pages.length > 0) {
          const { onboardingPages: resolvedOnboardingPages } = splitCustomPages(pages);
          setCustomPages([...pages].sort((a, b) => a.order - b.order));
          
          // Only set initial flow state if NOT resuming from SSO
          // SSO resume logic will set the correct page index
          if (!isResume) {
            // Start onboarding if any onboarding page is configured, else capture
            if (resolvedOnboardingPages.length > 0) {
              setFlowPhase('onboarding');
              setCurrentPageIndex(0);
            } else {
              setFlowPhase('capture');
            }
          }
        } else {
          // No custom pages, so go straight to capture
          if (!isResume) {
            setFlowPhase('capture');
          }
        }

        // Get frames assigned to this event
        // A text-free frame with a message area carries the event's messages (camera#366); it is not a frame the guest picks.
        const rememberedChoice = recallCaptureSelection(window.sessionStorage, eventId);
        const display = (eventData.frameMessageSelectionDisplay ?? 'automatic') as FrameMessageSelectionDisplay;
        const activeFrameAssignments: EventFrameAssignment[] = (eventData.frames || []).filter((frame: EventFrameAssignment) => frame.isActive && frame.frameDetails?.hasMessageArea !== true);
        const frameIds = activeFrameAssignments.map((frame: EventFrameAssignment) => frame.frameId);

        if (frameIds.length > 0) {
          // The frames of this event: the active library items behind its active assignments, newest first, read from the event data itself
          // (a separate list of the library would miss an event's own uploads, camera#361).
          const eventFrames: Frame[] = activeFrameAssignments
            .map((assignment: EventFrameAssignment) => assignment.frameDetails)
            .filter((details): details is NonNullable<EventFrameAssignment['frameDetails']> => !!details && details.isActive !== false && typeof details.imageUrl === 'string' && details.imageUrl.length > 0)
            .sort((a, b) => String(b.createdAt ?? '').localeCompare(String(a.createdAt ?? '')))
            .map((details) => ({ frameId: details.frameId, name: details.name ?? '', imageUrl: details.imageUrl as string, width: details.width ?? 0, height: details.height ?? 0, tileStyle: eventData.frameSelectionTiles?.[details.frameId] }));
          setFrames(eventFrames);

          const configuredLayout = storedFrameSelection(eventData.frameSelection)?.layout;
          const frameIsGuestSelectable = eventFrames.length > 1 && (display === 'show' ||
            (display !== 'hide' && display !== 'messages-only' && configuredLayout?.mode === 'user'));
          const restoredFrame = frameIsGuestSelectable && rememberedChoice?.choice.layoutId
            ? eventFrames.find((frame) => frame.frameId === rememberedChoice.choice.layoutId) ?? null
            : null;
          const restoredChoice = restoredFrame ? { layoutId: restoredFrame.frameId, messageIndex: null } : NO_CHOICE;
          setChoice(restoredChoice);
          if (restoredFrame) rememberCaptureSelection(window.sessionStorage, eventId, restoredChoice);
          else forgetCaptureSelection(window.sessionStorage, eventId);
          if (restoredFrame) setSelectedFrame(restoredFrame);
          
          // Auto-select if only one frame
          if (eventFrames.length === 1) {
            setSelectedFrame(eventFrames[0]);
            setStep('capture-photo');
          } else if (eventFrames.length > 1 && (hasOrderedFrameMessagePage || eventData.frameMessageSelectionDisplay === 'hide' || eventData.frameMessageSelectionDisplay === 'messages-only' || (storedFrameSelection(eventData.frameSelection)?.layout.mode !== 'user' && storedFrameSelection(eventData.frameSelection)))) {
            // The editor picks the frame or it is random (epic 444): there is no frame step, the frame is drawn when the camera step opens.
            setStep('capture-photo');
          }
        } else {
          // No frame of its own: the generated frame if there is one, else no frame at all. Under the editor's setting the user is asked for the design and the message first when they choose.
          setGeneratedFrame(eventData.generatedFrame ?? null);
          const selectableFrame = frameWithSelectionDisplay(eventData.generatedFrame, display);
          if (selectableFrame && rememberedChoice) {
            const allowedLayouts = layoutsToChoose(selectableFrame);
            const layoutId = allowedLayouts.some((variant) => layoutIdOf(variant) === rememberedChoice.choice.layoutId)
              ? rememberedChoice.choice.layoutId
              : null;
            const allowedMessages = messagesToChoose(selectableFrame, { layoutId, messageIndex: null });
            const messageIndex = allowedMessages.some((variant) => variant.index === rememberedChoice.choice.messageIndex && variant.message === rememberedChoice.messageText)
              ? rememberedChoice.choice.messageIndex
              : null;
            const restoredChoice = { layoutId, messageIndex };
            setChoice(restoredChoice);
            const messageText = messageIndex === null
              ? null
              : selectableFrame.variants.find((variant) => variant.index === messageIndex)?.message ?? null;
            if (layoutId || messageIndex !== null) rememberCaptureSelection(window.sessionStorage, eventId, restoredChoice, messageText);
            else forgetCaptureSelection(window.sessionStorage, eventId);
          } else {
            setChoice(NO_CHOICE);
            forgetCaptureSelection(window.sessionStorage, eventId);
          }
          setStep(hasOrderedFrameMessagePage ? 'capture-photo' : nextStep(frameWithSelectionDisplay(eventData.generatedFrame, eventData.frameMessageSelectionDisplay), NO_CHOICE));
        }
      } catch (error) {
        console.error('Error fetching event data:', error);
      } finally {
        setIsLoading(false);
      }
    }

    fetchData();
  }, [eventId]);

  useEffect(() => {
    if (!selectedFrame?.imageUrl || selectedFrame.generated) {
      setFrameIntrinsicAspect(null);
      return;
    }
    let cancelled = false;
    void loadImageAspectRatio(selectedFrame.imageUrl).then(
      (aspect) => {
        if (!cancelled) setFrameIntrinsicAspect(aspect);
      },
      () => {
        if (!cancelled) setFrameIntrinsicAspect(null);
      }
    );
    return () => {
      cancelled = true;
    };
  }, [selectedFrame?.frameId, selectedFrame?.imageUrl, selectedFrame?.generated]);

  // The dark area of an own frame is its silhouette (lib/frame/dark-area.ts): one method for every event, in the live view and in the move-and-zoom step; a vetted event never shows the
  // real frame (camera#265).
  const ownFrameUrl = selectedFrame && !selectedFrame.generated ? selectedFrame.imageUrl : null;
  useEffect(() => {
    if (!ownFrameUrl) {
      setSilhouetteUrl(null);
      return;
    }
    let cancelled = false;
    void frameSilhouette(ownFrameUrl).then((url) => {
      if (!cancelled) setSilhouetteUrl(url);
    });
    return () => {
      cancelled = true;
    };
  }, [ownFrameUrl]);
  const darkArea = darkAreaUrl({ vetted, generated: Boolean(selectedFrame?.generated), frameUrl: selectedFrame?.imageUrl ?? null, silhouetteUrl });

  const compositeImageWithFrame = useCallback(async () => {
    if (!capturedImage || !selectedFrame) return;

    setIsProcessing(true);

    try {
      const photoImg = await loadPicture(capturedImage);
      // A frame that cannot be loaded never stops the photo (finding U-01). A vetted event needs its frame here only for the size of the picture: the server puts the frame on when the photo is
      // approved. Any other event tries twice, then sends the photo without the frame and says so; the chosen frame stays recorded with the photo.
      const frameImg = await loadPicture(selectedFrame.imageUrl)
        .catch((error) => (vetted ? Promise.reject(error) : loadPicture(selectedFrame.imageUrl)))
        .catch((error) => {
          console.warn('The frame could not be loaded; the photo goes on without it:', error);
          return null;
        });
      frameLeftOut.current = !frameImg && !vetted;
      if (frameLeftOut.current) notifyCapture('warning', t('flow.frameLeftOut'), { sticky: true });

      const canvas = document.createElement('canvas');
      const ctx = canvas.getContext('2d');
      if (!ctx) throw new Error('Canvas not supported');

      const maxDimension = 2048;
      // The photo is already cropped to the shape of the frame.
      let targetWidth = (frameImg ?? photoImg).width;
      let targetHeight = (frameImg ?? photoImg).height;
      
      if (targetWidth > maxDimension || targetHeight > maxDimension) {
        const scale = Math.min(maxDimension / targetWidth, maxDimension / targetHeight);
        targetWidth = Math.floor(targetWidth * scale);
        targetHeight = Math.floor(targetHeight * scale);
      }

      canvas.width = targetWidth;
      canvas.height = targetHeight;
      setImageDimensions({ width: targetWidth, height: targetHeight });
      ctx.drawImage(photoImg, 0, 0, canvas.width, canvas.height);
      // A vetted event gets its plain photo: the frame is put on by the server once the photo is approved (camera#265).
      if (!vetted && frameImg) ctx.drawImage(frameImg, 0, 0, canvas.width, canvas.height);

      const composite = canvas.toDataURL('image/jpeg', 0.85);
      setCompositeImage(composite);
    } catch (error) {
      console.error('Error compositing image:', error);
      notifyCapture('error', errorFrameMessage);
      // Back on the reframe screen with Continue ready, so the user can press it again.
      setSaveRequested(false);
      setCapturedImage(null);
    } finally {
      setIsProcessing(false);
    }
  }, [capturedImage, errorFrameMessage, selectedFrame, t, vetted]);

  // Composite image with frame when photo is captured (or just use photo if no frame)
  useEffect(() => {
    if (capturedImage) {
      if (selectedFrame) {
        void compositeImageWithFrame();
      } else {
        // No frame - use captured image, optionally resize to 16:9 aspect ratio
        // For frameless events, keep the maximum camera view in 16:9
        const img = new window.Image();
        img.onload = () => {
          const canvas = document.createElement('canvas');
          const ctx = canvas.getContext('2d');
          if (!ctx) {
            setCompositeImage(capturedImage);
            return;
          }
          
          // Calculate 16:9 dimensions from image
          const targetAspect = 16 / 9;
          const imgAspect = img.width / img.height;
          
          let targetWidth = img.width;
          let targetHeight = img.height;
          
          // If image is not 16:9, crop to 16:9 (take center portion)
          if (Math.abs(imgAspect - targetAspect) > 0.01) {
            if (imgAspect > targetAspect) {
              // Image is wider than 16:9, crop width
              targetWidth = img.height * targetAspect;
              targetHeight = img.height;
            } else {
              // Image is taller than 16:9, crop height
              targetWidth = img.width;
              targetHeight = img.width / targetAspect;
            }
          }
          
          // Limit size to max 2048px on longest side
          const maxDimension = 2048;
          if (targetWidth > maxDimension || targetHeight > maxDimension) {
            const scale = Math.min(maxDimension / targetWidth, maxDimension / targetHeight);
            targetWidth = Math.floor(targetWidth * scale);
            targetHeight = Math.floor(targetHeight * scale);
          }
          
          canvas.width = targetWidth;
          canvas.height = targetHeight;
          
          // Store dimensions for submission
          setImageDimensions({ width: targetWidth, height: targetHeight });
          
          // Draw scaled/cropped image
          const sourceX = (img.width - (targetHeight * targetAspect)) / 2;
          const sourceY = (img.height - (targetWidth / targetAspect)) / 2;
          const sourceWidth = imgAspect > targetAspect ? targetHeight * targetAspect : img.width;
          const sourceHeight = imgAspect > targetAspect ? img.height : targetWidth / targetAspect;
          
          ctx.drawImage(
            img,
            Math.max(0, sourceX), Math.max(0, sourceY),
            sourceWidth, sourceHeight,
            0, 0,
            canvas.width, canvas.height
          );
          
          const composite = canvas.toDataURL('image/jpeg', 0.85);
          setCompositeImage(composite);
        };
        img.onerror = () => setCompositeImage(capturedImage);
        img.src = capturedImage;
      }
    }
  }, [capturedImage, compositeImageWithFrame, selectedFrame, confirmRun]);

  const handleFrameSelect = (frame: Frame) => {
    setSelectedFrame(frame);
    const next = { ...choice, layoutId: frame.frameId };
    setChoice(next);
    rememberCaptureSelection(window.sessionStorage, eventId, next);
    lastDrawKey.current = frame.frameId;
  };

  // The welcome e-mail (epic 463): once the user is identified (a typed name and e-mail, or a sign-in) and the event sends it, the server is told, once for each address on this device. The
  // server sends it once for each event and address anyway; the address is not verified, so the e-mail is only the welcome note and the link to the event.
  const welcomedFor = useRef<string | null>(null);
  const identifiedEmail = collectedData.userInfo?.email?.trim().toLowerCase() || '';
  const identifiedName = collectedData.userInfo?.name || '';
  useEffect(() => {
    if (!event?.welcomeEmailEnabled || !identifiedEmail || welcomedFor.current === identifiedEmail) return;
    welcomedFor.current = identifiedEmail;
    void fetch(`/api/events/${encodeURIComponent(eventId)}/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: identifiedName, email: identifiedEmail }),
    }).catch(() => undefined);
  }, [event?.welcomeEmailEnabled, identifiedEmail, identifiedName, eventId]);

  // How users get the layout and the message (epic 444). The generated frame carries the editor's setting; without it the page keeps the random image at every shutter press.
  const selectionDisplay = event?.frameMessageSelectionDisplay ?? 'automatic';
  const selectionFrame = useMemo(() => frameWithSelectionDisplay(generatedFrame, selectionDisplay), [generatedFrame, selectionDisplay]);
  const selection = frames.length === 0 ? (selectionFrame?.selection ?? null) : null;
  // The same setting for an event with several complete frames of its own: only the design applies (a complete frame has no message).
  const ownLayout = useMemo(() => {
    if (frames.length <= 1) return null;
    if (selectionDisplay === 'show') return { mode: 'user' as const, pick: null };
    const configured = storedFrameSelection(event?.frameSelection)?.layout ?? null;
    if (selectionDisplay === 'hide' || selectionDisplay === 'messages-only') return { mode: 'random' as const, pick: null };
    return configured;
  }, [event?.frameSelection, frames.length, selectionDisplay]);
  const layoutChoices = useMemo(() => (selection && selectionFrame ? layoutsToChoose(selectionFrame) : []), [selection, selectionFrame]);
  const messageChoices = useMemo(() => (selection && selectionFrame ? messagesToChoose(selectionFrame, choice) : []), [selection, selectionFrame, choice]);
  // Whether the page ever asks for a design or a message, for the step list: the message is asked whenever the user chooses it and the event has more than one.
  const asksLayout = layoutChoices.length > 0 && selection?.layout.mode === 'user';
  const asksMessage = Boolean(
    selection && selectionFrame && selection.message.mode === 'user' &&
    (asksLayout && selection.layout.mode === 'user' && choice.layoutId
      ? messageChoices.length > 0
      : messagesToChoose(selectionFrame, { layoutId: null, messageIndex: null }).length > 0),
  );

  // The image or frame of a photo is drawn when the camera step opens, so the live view and the move-and-zoom step show the dark area of the design that photo gets; a retake draws again.
  useEffect(() => {
    if (step !== 'capture-photo') return;
    if (selection && selectionFrame) {
      const variant = drawVariant(selectionFrame, choice, lastDrawKey.current);
      if (variant) {
        lastDrawKey.current = variantKeyOf(variant);
        setSelectedFrame(variantFrame(variant));
      }
    } else if (ownLayout && (ownLayout.mode !== 'user' || !frameMessagePageBeforePhoto)) {
      if (ownLayout.mode === 'user' && choice.layoutId && lastDrawKey.current === choice.layoutId) {
        return;
      }
      // When the choice comes after the camera, the live view uses a random frame; the user's own choice replaces it before the photo is sent.
      const draw = ownLayout.mode === 'user' ? { mode: 'random' as const, pick: null } : ownLayout;
      const own = drawOwnFrame(frames, draw, lastDrawKey.current);
      if (own) {
        lastDrawKey.current = own.frameId;
        setSelectedFrame(own);
      } else {
        setStep('select-frame');
      }
    }
  }, [step, selection, selectionFrame, choice, ownLayout, frames, frameMessagePageBeforePhoto]);

  const handleLayoutSelect = (variant: CaptureVariant) => {
    if (!selectionFrame) return;
    const next = chooseLayout(selectionFrame, choice, layoutIdOf(variant));
    setChoice(next);
    const messageText = next.messageIndex === null
      ? null
      : selectionFrame.variants.find((candidate) => candidate.index === next.messageIndex)?.message ?? null;
    rememberCaptureSelection(window.sessionStorage, eventId, next, messageText);
  };

  const handleMessageSelect = (variant: CaptureVariant) => {
    const next = { ...choice, messageIndex: variant.index };
    setChoice(next);
    rememberCaptureSelection(window.sessionStorage, eventId, next, variant.message);
  };

  // The steps the user sees in the list at the top: the frame when there are several of the event's own and the user picks, the design and the message when the user chooses them.
  const asksFrame = frames.length > 1 && !(ownLayout && ownLayout.mode !== 'user');
  const asksAnySelection = asksFrame || asksLayout || asksMessage;
  const selectionComplete = frames.length > 0
    // After the camera a frame is already drawn for the live view: only the user's own choice counts.
    ? (!asksFrame || (choiceAfterPhoto ? choice.layoutId !== null : selectedFrame !== null))
    : nextStep(selectionFrame, choice) === 'capture-photo';
  const selectorRunsAfterCamera = asksAnySelection && choiceAfterPhoto;
  const chosenFrameId = choiceAfterPhoto ? choice.layoutId : selectedFrame?.frameId ?? null;
  // The step is named after what is really asked (finding U-22).
  const selectionStepLabel = t(asksMessage ? (asksFrame || asksLayout ? 'flow.step.selectFrameMessage' : 'flow.step.selectMessage') : asksLayout ? 'flow.step.selectLayout' : 'flow.step.selectFrame');
  const selectionProgressStep = { id: 'selection', label: selectionStepLabel, steps: ['select-frame' as const, 'select-layout' as const, 'select-message' as const] };
  const captureProgressStep = { id: 'capture', label: t('flow.step.capture'), steps: ['capture-photo' as const] };
  const saveProgressStep = { id: 'save', label: t('flow.step.save'), steps: ['reframe' as const, 'preview' as const] };
  // The selector is a movable journey page. Keep the compact progress indicator in the same order as the configured flow:
  // before Take Photo it comes first; after Take Photo it is asked for the photo just taken, before the upload.
  const progressSteps: Array<{ id: string; label: string; steps: Array<typeof step> }> = asksAnySelection
    ? selectorRunsAfterCamera
      ? [captureProgressStep, selectionProgressStep, saveProgressStep]
      : [selectionProgressStep, captureProgressStep, saveProgressStep]
    : [captureProgressStep, saveProgressStep];
  const currentJourneyPages = flowPhase === 'onboarding'
    ? onboardingPages
    : flowPhase === 'presubmit'
      ? presubmitPages
      : flowPhase === 'thankyou'
        ? thankYouPages
        : [];
  const activeProgressStep = currentJourneyPages[currentPageIndex]?.pageId === DEFAULT_FRAME_MESSAGE_SELECTION_PAGE_ID
    ? 'select-frame'
    : step;

  // Territories of the generated frame for the live view, taken from its first image (the layers are the same in all of them).
  // Under the editor's setting the design is drawn before the camera step opens, so the territories are those of that design.
  const liveTerritories = useMemo(
    () => selectedFrame?.generated?.territories ?? (generatedFrame && frames.length === 0 ? territoriesOf(generatedFrame.variants[0]) : undefined),
    [selectedFrame?.generated?.territories, generatedFrame, frames.length]
  );

  // Width over height of the frame the photo is cropped to (16:9 when the event has no frame).
  const captureAspect = selectedFrame
    ? frameIntrinsicAspect ??
      (selectedFrame.width > 0 && selectedFrame.height > 0 ? selectedFrame.width / selectedFrame.height : 16 / 9)
    : 16 / 9;
  // Width over height of the photo on the preview step (the final picture once it is made, else the frame's shape).
  const previewAspect = imageDimensions ? imageDimensions.width / imageDimensions.height : captureAspect;

  // The camera records the whole image; the fan then moves and zooms it inside the frame in the
  // reframe step (camera#209), whose default is the largest crop that fills the frame.
  /** The uploaded original of a photo that is given up is taken away again. */
  const discardStoredOriginal = () => {
    if (!storedOriginal || !event) return;
    void fetch(TEMPORARY_CAPTURE_DELETE_ENDPOINT, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ eventId: event.eventId, url: storedOriginal.url }),
      keepalive: true,
    }).catch(() => undefined);
  };

  const handleCameraCapture = (capture: FullFrameCapture) => {
    clearCaptureNotices();
    frameLeftOut.current = false;
    discardStoredOriginal();
    // Without the editor's setting a random image is picked for this shutter press; with it the image was drawn when the camera step opened.
    if (selection && selectionFrame) {
      // The camera can be used before the effect that prepares its selected design has run (most visible on the message-only page).
      // Resolve it at the shutter too, and discard a stale design if the guest changed their message just before taking the photo.
      const allowed = fitting(selectionFrame, choice);
      const selectedImageUrl = selectedFrame?.generated ? selectedFrame.imageUrl : null;
      const currentIsAllowed = Boolean(
        selectedImageUrl && allowed.some((variant) => variant.imageUrl === selectedImageUrl),
      );
      if (!currentIsAllowed) {
        const variant = drawVariant(selectionFrame, choice, lastDrawKey.current);
        if (variant) {
          lastDrawKey.current = variantKeyOf(variant);
          setSelectedFrame(variantFrame(variant));
        }
      }
    } else if (generatedFrame && !selection) {
      const variant = pickVariant(generatedFrame, lastVariantIndex.current);
      if (variant) {
        lastVariantIndex.current = variant.index;
        setSelectedFrame(variantFrame(variant));
      }
    }
    // A retake must never reuse a previous capture's composite while the new crop is rendering.
    setCapturedImage(null);
    setCompositeImage(null);
    setImageDimensions(null);
    setStoredOriginal(null);
    setConfirmedReframe(null);
    originalCaptureIdRef.current = null;
    captureSecretRef.current = null;
    setCapturedOriginal(capture);
    if (selectorRunsAfterCamera) {
      // The recording reads "taken" from the move camera to move-and-zoom; the choice lies between them here.
      if (journeyOn && captureMethod) journey.record('photo.taken', captureMethod);
      setStep('select-frame');
      return;
    }
    setStep('reframe');
  };

  /** Continue on the choice: before the camera it opens the camera; after it, the choice is put on the photo just taken (finding U-03). */
  const handleChoiceDone = () => {
    if (!capturedOriginal || !selectorRunsAfterCamera) {
      setStep('capture-photo');
      return;
    }
    if (selection && selectionFrame) {
      const variant = drawVariant(selectionFrame, choice, lastDrawKey.current);
      if (variant) {
        lastDrawKey.current = variantKeyOf(variant);
        setSelectedFrame(variantFrame(variant));
      }
    }
    setStep('reframe');
  };

  // TOVÁBB is the guest's confirmation: save through the established submissions upload,
  // then continue only after the server has stored the photo.
  const handleReframeDone = (result: ReframeResult) => {
    // The frame compositor runs asynchronously; clear the previous composite so the upload waits for this confirmed crop.
    setCompositeImage(null);
    setCapturedImage(result.dataUrl);
    setConfirmedReframe(result.record);
    setConfirmRun((run) => run + 1);
    clearCaptureNotices();
    setSaveRequested(true);
  };

  // Release the camera-sized original when the finished preview is reached; the submitted frame-sized image stays available for preview.
  useEffect(() => {
    if (step === 'preview') setCapturedOriginal(null);
  }, [step]);

  const handleReframeRetake = () => {
    discardStoredOriginal();
    setStoredOriginal(null);
    setConfirmedReframe(null);
    originalCaptureIdRef.current = null;
    captureSecretRef.current = null;
    setCapturedOriginal(null);
    setCapturedImage(null);
    setCompositeImage(null);
    setImageDimensions(null);
    setGalleryTick(false);
    setStep('capture-photo');
  };

  /**
   * The records of an acceptance on the Who-are-you page that was optional and left unticked (issue 558): one per checkbox it stands for, with the sentence the user saw and `accepted: false`. None when the
   * acceptance is required (the page did not let the user pass without it), was ticked, or is not on the Who-are-you page.
   */
  const declinedAcceptance = () => {
    if (!acceptanceBox) return [];
    const pageItems = shownCheckboxes(consentCheckboxes(acceptanceBox.config));
    const legalItems = pageItems.filter((item) => item.kind !== 'marketing');
    const records: CollectedData['consents'] = [];
    if (event?.effectiveAcceptanceRequired === false && legalItems.length > 0 && !collectedData.consents.some((record) => record.pageId === acceptanceBox.pageId && record.kind !== 'marketing' && record.accepted)) {
      const shownText = sentenceText(acceptanceSentence(legalItems, language, uiTexts));
      records.push(...consentRecords({ pageId: acceptanceBox.pageId, pageType: 'accept' }, { accepted: true, acceptedAt: new Date().toISOString(), unticked: legalItems, shownText }));
    }
    const marketingItem = pageItems.find((item) => item.kind === 'marketing');
    if (marketingItem && !collectedData.consents.some((record) => record.pageId === acceptanceBox.pageId && record.kind === 'marketing')) {
      records.push(...consentRecords({ pageId: acceptanceBox.pageId, pageType: 'accept' }, { accepted: true, acceptedAt: new Date().toISOString(), unticked: [{ ...marketingItem, required: false }] }));
    }
    return records;
  };

  const moveToThankYouRef = useRef<() => void>(() => undefined);
  const handleSave = async () => {
    if (!compositeImage || !event || !capturedOriginal || !confirmedReframe) return;

    // The notice that the frame was left out stays readable while the photo is sent.
    if (!frameLeftOut.current) clearCaptureNotices();
    if (selection && selectionFrame) {
      const allowed = fitting(selectionFrame, choice);
      const selectedImageUrl = selectedFrame?.generated ? selectedFrame.imageUrl : null;
      if (!selectedImageUrl || !allowed.some((variant) => variant.imageUrl === selectedImageUrl)) {
        notifyCapture('error', errorFrameMessage);
        return;
      }
    }
    setIsSaving(true);
    journey.uploadStarted(captureMethod ?? 'system');

    try {
      // Keep retries tied to one stable source identity and Blob path. The signed
      // completion callback mirrors this exact file before the submission can attach it.
      let captureId = originalCaptureIdRef.current ?? newCaptureId();
      originalCaptureIdRef.current = captureId;
      const captureSecret = captureSecretRef.current ?? newCaptureSecret();
      captureSecretRef.current = captureSecret;
      let originalForAttempt = storedOriginal;
      if (!originalForAttempt) {
        // A stored original is never overwritten (P0-27): when this id's upload target already exists, take one new capture id.
        const { result: uploaded, captureId: uploadedCaptureId } = await uploadOriginalOnce(
          captureId,
          (id) => uploadBlobFromClient(
            `originals/${event.eventId}/${id}.jpg`,
            capturedOriginal.blob,
            {
              access: 'public',
              contentType: 'image/jpeg',
              handleUploadUrl: ORIGINAL_UPLOAD_ENDPOINT,
              clientPayload: JSON.stringify({ eventId: event.eventId, captureId: id }),
            },
          ),
          (id) => { originalCaptureIdRef.current = id; },
        );
        captureId = uploadedCaptureId;
        originalForAttempt = {
          url: uploaded.url,
          width: capturedOriginal.width,
          height: capturedOriginal.height,
          reframe: confirmedReframe,
        };
        setStoredOriginal(originalForAttempt);
      }

      // Include userInfo and consents in the submission payload
      const submissionData: {
        imageData: string;
        frameId: string | null;
        eventId: string;
        eventName: string;
        partnerId: string | null;
        partnerName: string | null;
        imageWidth: number;
        imageHeight: number;
        originalImageUrl: string;
        originalImageWidth: number;
        originalImageHeight: number;
        captureId: string;
        captureSecret: string;
        reframe: ReframeRecord;
        userInfo?: WhoAreYouPageData;
        consents?: CollectedData['consents'];
        shareOptIn?: boolean;
        publicGalleryConsentVersion?: 1;
        // The message and image of the generated default frame this photo used (camera#236).
        frameVariant?: { index: number | null; message: string | null; imageUrl: string };
        sourceSlug?: string;
      } = {
        imageData: compositeImage,
        frameId: selectedFrame?.generated ? null : selectedFrame?.frameId || null,  // Optional frame
        eventId: event.eventId,  // Use event UUID, not URL parameter
        eventName: event.name,
        partnerId: event.partnerId,
        partnerName: event.partnerName,
        imageWidth: imageDimensions?.width || selectedFrame?.width || 1920,
        imageHeight: imageDimensions?.height || selectedFrame?.height || 1080,
        originalImageUrl: originalForAttempt.url,
        originalImageWidth: originalForAttempt.width,
        originalImageHeight: originalForAttempt.height,
        captureId,
        captureSecret,
        reframe: originalForAttempt.reframe,
        ...(sourceLinkSlug ? { sourceSlug: sourceLinkSlug } : {}),
        // The terms the user accepted cover showing the photo on the event's pledge wall (camera#344), unless the event asks for the user's own permission (issue 554): then only a ticked box makes the photo eligible,
        // and the version of the sentence goes with it; the server decides from the event's own setting too.
        shareOptIn: asksGallery ? galleryTick : true,
        ...(asksGallery && galleryTick ? { publicGalleryConsentVersion: 1 as const } : {}),
        ...(selectedFrame?.generated
          ? {
              frameVariant: {
                index: selectedFrame.generated.index,
                message: selectedFrame.generated.message,
                imageUrl: selectedFrame.imageUrl,
              },
            }
          : {}),
      };

      // Add collected data from custom pages
      if (collectedData.userInfo) {
        submissionData.userInfo = collectedData.userInfo;
      }
      // The acceptance on the Who-are-you page, when the event made it optional and the user left it unticked, is kept as shown and not ticked (issue 558).
      const consents = [...collectedData.consents, ...declinedAcceptance()];
      if (consents.length > 0) {
        submissionData.consents = consents;
      }
      
      const response = await fetch('/api/submissions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(submissionData),
      });

      if (!response.ok) {
        const errorData = await response.json().catch(() => ({}));
        console.error('Save failed:', response.status, errorData);
        throw new Error(errorData.error || t('flow.serverError', { status: response.status }));
      }

      const data = await response.json();
      const origin = canonicalPublicOrigin(window.location.origin, 'camera.messmass.com');
      // Response is wrapped in { success: true, data: { submission: {...} } }
      const rawId = data.data?.submission?._id ?? data.submission?._id;
      const submissionId =
        typeof rawId === 'string' && rawId.trim()
          ? rawId.trim()
          : rawId != null
            ? String(rawId)
            : '';
      if (!submissionId) {
        throw new Error(t('flow.noSubmissionId'));
      }
      journey.uploadFinished(captureMethod ?? 'system', true);
      // Later journey pages may choose the next photo's frame/message; preserve the composition that was just stored.
      setCapturedImage(null);
      setCapturedOriginal(null);
      setStoredOriginal(null);
      setConfirmedReframe(null);
      originalCaptureIdRef.current = null;
      captureSecretRef.current = null;
      setSavedCapture({ submissionId, captureSecret });
      const lookupKey = (data.data ?? data).pledgeLookupKey;
      setSavedLookup(typeof lookupKey === 'string' ? { submissionId, key: lookupKey } : null);
      writeCaptureResume(window.sessionStorage, { eventId, submissionId, captureSecret, ...(typeof lookupKey === 'string' ? { lookupKey } : {}) });
      // Keep the stored submission available while the guest completes the remaining journey pages.
      setSavedSubmissionId(submissionId);
      journey.saved(true);
      setHasFinalizedSubmissionEmail(false);
      // A photo of a vetted event is saved and waits for approval: no share link yet, the guest gets it by email.
      if ((data.data ?? data).pending === true) {
        if (presubmitPages.length > 0 && !presubmitDone) {
          setPendingApproval(true);
          setFlowPhase('presubmit');
          setCurrentPageIndex(0);
          if (pendingSavedMessageIsOwn) notifyCapture('success', pendingSavedMessage);
          return;
        }
        if (showApprovalWaitingPage) {
          setPendingApproval(true);
          setStep('preview');
          // The card on the preview step already says the photo waits (its title and its text), so the standard saved message is not shown on top of it: it ran into the card.
          // A saved message an editor wrote is their own choice and is still shown.
          if (pendingSavedMessageIsOwn) notifyCapture('success', pendingSavedMessage);
        } else {
          setPendingApproval(false);
          moveToThankYouRef.current();
          notifyCapture('success', sentAndWaiting, { sticky: true });
        }
        return;
      }
      const emailNotice = buildEmailDeliveryNotice(data.data?.submission?.metadata, language);
      const finalSuccessMessage = emailNotice
        ? `${successMessage}\n${emailNotice}`
        : successMessage;
      setShareUrl(`${origin}/share/${submissionId}`);
      if (presubmitPages.length > 0 && !presubmitDone) {
        setFlowPhase('presubmit');
        setCurrentPageIndex(0);
        if (!frameLeftOut.current) notifyCapture('success', finalSuccessMessage);
        return;
      }
      setStep('preview');

      if (!frameLeftOut.current) notifyCapture('success', finalSuccessMessage);
    } catch (error: unknown) {
      console.error('Error saving submission:', error);
      journey.uploadFinished(captureMethod ?? 'system', false);
      journey.saved(false);
      // The editor's own save-error text keeps its way (its ": Please try again." ending is dropped); the default is the dictionary's "Failed to save photo".
      const saveFailed = errorSaveMessage === t('flow.errorSave') ? t('flow.saveFailedPrefix') : errorSaveMessage.replace(': Please try again.', '');
      const reason = errorText(language, getErrorMessage(error, language));
      // It stays until the user acts on it, and says that nothing is lost (finding U-06).
      notifyCapture('error', `${saveFailed}: ${reason}${/[.!?。！।]$/.test(reason) ? '' : '.'} ${t('flow.saveRetry', { button: t('reframe.continue') })}`, { sticky: true });
      // Keep the confirmed photo on screen so the user can retry this same upload.
    } finally {
      setIsSaving(false);
    }
  };

  // The photo is saved as soon as Continue has made its picture; nothing else is asked in between (camera#344).
  const handleSaveRef = useRef(handleSave);
  useEffect(() => {
    handleSaveRef.current = handleSave;
  });
  useEffect(() => {
    if (!saveRequested || !compositeImage || isSaving) return;
    setSaveRequested(false);
    void handleSaveRef.current();
  }, [saveRequested, compositeImage, isSaving]);

  /** The capture secret of exactly this saved photo (memory first, then session storage), or nothing for any other photo. */
  const withCaptureSecret = useCallback((submissionId: string, body: Record<string, unknown>) => {
    let captureSecret: string | undefined;
    if (savedCapture?.submissionId === submissionId) captureSecret = savedCapture.captureSecret;
    else {
      try {
        captureSecret = captureSecretFor(window.sessionStorage, eventId, submissionId);
      } catch {
        captureSecret = undefined;
      }
    }
    return JSON.stringify(captureSecret ? { ...body, captureSecret } : body);
  }, [savedCapture, eventId]);

  type SubmissionWriteResult = { ok: true } | { ok: false; status?: number };
  const updateSubmissionContact = async (submissionId: string, userInfo: WhoAreYouPageData): Promise<SubmissionWriteResult> => {
    try {
      const response = await fetch(`/api/submissions/${submissionId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: withCaptureSecret(submissionId, {
          action: 'update_user_info',
          userInfo,
        }),
      });

      if (!response.ok) {
        const errorData = await response.json().catch(() => ({}));
        console.warn('Could not persist guest contact on submission:', response.status, errorData);
        return { ok: false, status: response.status };
      }

      return { ok: true };
    } catch (error) {
      console.warn('Could not persist guest contact on submission:', error);
      return { ok: false };
    }
  };

  const updateSubmissionContactDraft = async (userInfo: Partial<WhoAreYouPageData>) => {
    if (flowPhase !== 'presubmit' || !savedSubmissionId) return true;
    try {
      const response = await fetch(`/api/submissions/${savedSubmissionId}`, {
        method: 'PATCH',
        keepalive: true,
        headers: { 'Content-Type': 'application/json' },
        body: withCaptureSecret(savedSubmissionId, { action: 'save_user_info_draft', userInfo }),
      });
      if (!response.ok) {
        const errorData = await response.json().catch(() => ({}));
        console.warn('Could not autosave guest contact on submission:', response.status, errorData);
        return false;
      }
      return true;
    } catch (error) {
      console.warn('Could not autosave guest contact on submission:', error);
      return false;
    }
  };

  const updateSubmissionConsents = async (submissionId: string, consents: CollectedData['consents']): Promise<SubmissionWriteResult> => {
    if (consents.length === 0) return { ok: true };
    try {
      const response = await fetch(`/api/submissions/${submissionId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: withCaptureSecret(submissionId, { action: 'append_consents', consents }),
      });
      if (!response.ok) {
        const errorData = await response.json().catch(() => ({}));
        console.warn('Could not persist consent on submission:', response.status, errorData);
        return { ok: false, status: response.status };
      }
      return { ok: true };
    } catch (error) {
      console.warn('Could not persist consent on submission:', error);
      return { ok: false };
    }
  };

  const finalizeSubmissionEmail = useCallback(async (submissionId: string, userInfo?: WhoAreYouPageData | null) => {
    if (isFinalizingSubmission || hasFinalizedSubmissionEmail) {
      return false;
    }

    setIsFinalizingSubmission(true);
    try {
      const response = await fetch(`/api/submissions/${submissionId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: withCaptureSecret(submissionId, {
          action: 'finalize',
          ...(userInfo ? { userInfo } : {}),
        }),
      });

      if (!response.ok) {
        const errorData = await response.json().catch(() => ({}));
        console.warn('Could not finalize submission email dispatch:', response.status, errorData);
        return false;
      }

      setHasFinalizedSubmissionEmail(true);
      return true;
    } catch (error) {
      console.warn('Could not finalize submission email dispatch:', error);
      return false;
    } finally {
      setIsFinalizingSubmission(false);
    }
  }, [isFinalizingSubmission, hasFinalizedSubmissionEmail, withCaptureSecret]);

  const finalizeSubmissionForEventEnd = useCallback(() => {
    if (!savedSubmissionId || !shareUrl || hasFinalizedSubmissionEmail || isFinalizingSubmission) {
      return;
    }

    void finalizeSubmissionEmail(savedSubmissionId, collectedData.userInfo);
  }, [savedSubmissionId, shareUrl, hasFinalizedSubmissionEmail, isFinalizingSubmission, collectedData.userInfo, finalizeSubmissionEmail]);

  const handleCopyLink = async () => {
    if (!shareUrl) return;
    journey.record('share.click', 'copy');

    try {
      await navigator.clipboard.writeText(shareUrl);
      notifyCapture('success', linkCopiedMessage);
    } catch (error) {
      console.error('Error copying link:', error);
      notifyCapture('error', copyErrorMessage);
    }
  };

  const handleShareSocial = (platform: string) => {
    if (!shareUrl) {
      notifyCapture('warning', saveFirstMessage);
      return;
    }

    const text = shareCaptionForSocial;
    let url = '';

    switch (platform) {
      case 'facebook':
        url = `https://www.facebook.com/sharer/sharer.php?u=${encodeURIComponent(shareUrl)}`;
        break;
      case 'twitter':
        url = `https://twitter.com/intent/tweet?text=${encodeURIComponent(text)}&url=${encodeURIComponent(shareUrl)}`;
        break;
      case 'linkedin':
        url = `https://www.linkedin.com/sharing/share-offsite/?url=${encodeURIComponent(shareUrl)}`;
        break;
      case 'whatsapp':
        url = `https://wa.me/?text=${encodeURIComponent(text + ' ' + shareUrl)}`;
        break;
    }

    if (url) {
      journey.record('share.click', platform);
      window.open(url, '_blank', 'width=600,height=400');
    }
  };

  // Custom page navigation handlers

  const enterCaptureStep = useCallback(() => {
    if (customPages.some((page) => page.pageId === DEFAULT_FRAME_MESSAGE_SELECTION_PAGE_ID)) {
      setStep('capture-photo');
      return;
    }
    if (selectedFrame) {
      setStep('capture-photo');
      return;
    }
    if (frames.length === 0) {
      setStep(nextStep(selectionFrame, choice));
      return;
    }
    setStep(ownLayout && ownLayout.mode !== 'user' ? 'capture-photo' : 'select-frame');
  }, [customPages, selectedFrame, frames.length, selectionFrame, choice, ownLayout]);

  // Check for SSO resume after event settings and the capture-step selector are ready. Keep the
  // loading screen in place until the next configured page or a concrete capture step is chosen.
  useEffect(() => {
    if (isLoading) return;
    const urlParams = new URLSearchParams(window.location.search);
    const isResume = urlParams.get('resume') === 'true';
    const resumePageId = urlParams.get('pageId');
    const rawResumePhase = urlParams.get('phase') === 'presubmit' ? 'presubmit' : 'onboarding';

    if (!isResume || resumeHandled.current) return;
    resumeHandled.current = true;
    setResumePending(true);
    const numericPageIndex = urlParams.get('page');
    let pageIndex = numericPageIndex !== null && /^\d{1,2}$/.test(numericPageIndex) ? Number(numericPageIndex) : null;
    const resumePhase: 'onboarding' | 'presubmit' = rawResumePhase;
    if (resumePageId) {
      const phasePages = rawResumePhase === 'presubmit' ? presubmitPages : onboardingPages;
      const foundIndex = phasePages.findIndex((page) => page.pageId === resumePageId);
      // A stable page ID is authoritative. If that page was removed while the
      // guest was at SSO, never resume a different page just because its old
      // numeric position is now occupied by another step.
      pageIndex = foundIndex >= 0 ? foundIndex : null;
    }

    const cleanResumeUrl = () => window.history.replaceState({}, '', window.location.pathname);
    if (pageIndex === null || !Number.isInteger(pageIndex) || pageIndex < 0) {
      notifyCapture('error', t('login.captureRestoreError'), { sticky: true });
      setCurrentPageIndex(0);
      setFlowPhase(resumePhase);
      cleanResumeUrl();
      setResumePending(false);
      return;
    }

    void fetch('/api/auth/session')
      .then((res) => res.json())
      .then(async (sessionData) => {
        if (!sessionData.authenticated || !sessionData.user) {
          notifyCapture('error', `${t('flow.signin.failed')} ${t('flow.signin.hint')}`, { sticky: true });
          setCurrentPageIndex(pageIndex);
          setFlowPhase(resumePhase);
          return;
        }

        const remembered = recallConsents(window.sessionStorage, eventId);
        setCollectedData((prev) => ({
          ...prev,
          userInfo: {
            name: sessionData.user.name || '',
            email: sessionData.user.email || '',
          },
          consents: [...prev.consents, ...remembered.filter((record) => !prev.consents.some((c) => c.pageId === record.pageId && c.checkboxText === record.checkboxText))],
        }));

        if (resumePhase === 'presubmit') {
          const saved = readCaptureResume(window.sessionStorage, eventId);
          const returnedSubmissionId = urlParams.get('submission');
          const submissionId = typeof returnedSubmissionId === 'string' && /^[a-f\d]{24}$/i.test(returnedSubmissionId)
            ? returnedSubmissionId
            : saved?.submissionId ?? null;
          if (!submissionId) throw new Error('The saved photo reference is missing');
          // The secret goes only with the photo it belongs to: a `?submission=` that is not the stored photo gets none.
          const captureSecret = saved?.submissionId === submissionId ? saved.captureSecret : undefined;

          const linkResponse = await fetch(`/api/submissions/${submissionId}`, {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ action: 'link_account', ...(captureSecret ? { captureSecret } : {}) }),
          });
          if (!linkResponse.ok) throw new Error(`Could not link the saved photo to the signed-in account (${linkResponse.status})`);

          // The login page can carry required consent after the photo has already uploaded. SSO reloads
          // this page, so the checkbox records live in sessionStorage; persist them before moving past
          // login or the approved photo remains private and its emailed share link returns not found.
          if (!(await appendSubmissionConsents(fetch, submissionId, remembered, captureSecret))) {
            throw new Error('Could not save the consent given on the login page');
          }

          // OAuth reloads the page and clears its in-memory image state. Restore the image belonging
          // to this exact submission before leaving the post-capture pages, so Preview cannot be blank.
          const restoreResponse = await fetch(`/api/submissions/${submissionId}`);
          if (!restoreResponse.ok) throw new Error(`Could not restore the saved photo (${restoreResponse.status})`);
          const restorePayload = await restoreResponse.json();
          const restored = restorePayload.data ?? restorePayload;
          if (restored.submissionId !== submissionId || typeof restored.previewImageUrl !== 'string' || !restored.previewImageUrl) {
            throw new Error('The saved photo could not be matched to this login');
          }
          const origin = canonicalPublicOrigin(window.location.origin, 'camera.messmass.com');
          setSavedSubmissionId(submissionId);
          setCompositeImage(restored.previewImageUrl);
          if (saved?.submissionId === submissionId && saved.lookupKey) setSavedLookup({ submissionId, key: saved.lookupKey });
          setPendingApproval(restored.pending === true);
          setShareUrl(restored.pending === true ? null : `${origin}/share/${submissionId}`);
          setCurrentPageIndex(pageIndex + 1);
          setFlowPhase('presubmit');
          journey.record('journey.resume');
          return;
        }

        const nextPageIndex = pageIndex + 1;
        if (nextPageIndex < onboardingPages.length) {
          setCurrentPageIndex(nextPageIndex);
          setFlowPhase('onboarding');
        } else {
          setCurrentPageIndex(0);
          setFlowPhase('capture');
          enterCaptureStep();
        }
      })
      .catch((err) => {
        console.warn('Failed to restore the capture flow after sign-in:', err);
        notifyCapture('error', resumePhase === 'presubmit' ? t('login.captureRestoreError') : `${t('flow.signin.failed')} ${t('flow.signin.hint')}`, { sticky: true });
        setCurrentPageIndex(pageIndex);
        setFlowPhase(resumePhase);
      })
      .finally(() => {
        cleanResumeUrl();
        setResumePending(false);
      });
  }, [eventId, isLoading, t, captureSubmissionResumeKey, onboardingPages, presubmitPages, enterCaptureStep]);
  
  /**
   * Handle completion of Who Are You page
   * Stores user info and moves to next page
   */
  const handleWhoAreYouComplete = async (data: WhoAreYouPageData) => {
    setCollectedData(prev => ({
      ...prev,
      userInfo: data,
    }));

    // The submission already exists because TOVÁBB uploaded it before this page.
    if (savedSubmissionId) {
      const contactSave = await updateSubmissionContact(savedSubmissionId, data);
      if (!contactSave.ok) {
        // Do not let a guest leave the contact step with an address that only exists in client state.
        // The decision email and the admin contact details both depend on this write succeeding.
        notifyCapture('error', contactSave.status ? t('flow.serverError', { status: contactSave.status }) : t('flow.unexpectedError'));
        return;
      }
      const consents = [...collectedData.consents, ...declinedAcceptance()];
      const consentSave = await updateSubmissionConsents(savedSubmissionId, consents);
      if (!consentSave.ok) {
        notifyCapture('error', consentSave.status ? t('flow.serverError', { status: consentSave.status }) : t('flow.unexpectedError'));
        return;
      }
    }

    handleNextPage();
  };
  
  /**
   * Handle completion of Accept/CTA pages
   * Stores consent and moves to next page
   */
  const handleConsentComplete = async (page: CustomPage, data: AcceptPageData | CTAPageData) => {
    // A consent page with several checkboxes leaves one record per checkbox: its exact text, its link and the time (camera#330).
    // The same page answered again (the user came back to it) replaces its answer.
    const consents = [...collectedData.consents.filter((record) => record.pageId !== page.pageId), ...consentRecords({ pageId: page.pageId, pageType: page.pageType as 'accept' | 'cta', checkboxText: page.config.checkboxText }, data)];
    if (savedSubmissionId) {
      const consentSave = await updateSubmissionConsents(savedSubmissionId, consents);
      if (!consentSave.ok) {
        notifyCapture('error', consentSave.status ? t('flow.serverError', { status: consentSave.status }) : t('flow.unexpectedError'));
        return;
      }
    }
    setCollectedData(prev => ({ ...prev, consents }));
    // A sign-in on a later page leaves this page and comes back: what was accepted is kept for it (issue 523).
    rememberConsents(window.sessionStorage, eventId, consents);
    handleNextPage();
  };

  /**
   * The acceptance box on the Who-are-you page (issue 523) was ticked or cleared: the consent records of the consent page are made (one per checkbox, with the one sentence the user read)
   * or taken away. They are recorded when the box is ticked, not when the page is left, because a sign-in leaves the page and brings the user back to it.
   */
  const handleAcceptanceChange = (page: CustomPage, checked: boolean, shownText: string) => {
    const items = shownCheckboxes(consentCheckboxes(page.config)).filter((item) => item.kind !== 'marketing');
    const others = collectedData.consents.filter((record) => record.pageId !== page.pageId || record.kind === 'marketing');
    const consents = checked ? [...others, ...consentRecords({ pageId: page.pageId, pageType: 'accept', checkboxText: page.config.checkboxText }, { accepted: true, acceptedAt: new Date().toISOString(), items, shownText })] : others;
    setCollectedData(prev => ({ ...prev, consents }));
    rememberConsents(window.sessionStorage, eventId, consents);
  };

  const handleMarketingOptInChange = (page: CustomPage, item: ReturnType<typeof consentCheckboxes>[number], checked: boolean) => {
    const others = collectedData.consents.filter((record) => record.pageId !== page.pageId || record.kind !== 'marketing');
    const consents = [...others, ...consentRecords({ pageId: page.pageId, pageType: 'accept' }, {
      accepted: checked,
      acceptedAt: new Date().toISOString(),
      items: checked ? [{ ...item, required: false }] : [],
      unticked: checked ? [] : [{ ...item, required: false }],
    })];
    setCollectedData((prev) => ({ ...prev, consents }));
    rememberConsents(window.sessionStorage, eventId, consents);
  };

  /** The checkboxes of a consent page the user already ticked, when Back brings them to it again. */
  const tickedBefore = (page: CustomPage): boolean[] => {
    const listed = shownCheckboxes(consentCheckboxes(page.config));
    return (listed.length > 0 ? listed.map((item) => item.text) : [page.config.checkboxText ?? '']).map((text) =>
      collectedData.consents.some((record) => record.pageId === page.pageId && record.accepted && record.checkboxText === text));
  };

  const finishJourney = useCallback(() => {
    journey.finish();
    try {
      window.sessionStorage.removeItem(`camera-journey-start:${eventId}`);
    } catch {
      // Journey timing is optional and never affects the guest flow.
    }
  }, [eventId]);
  
  /** The post-capture journey pages are done: the photo was already saved on TOVÁBB. */
  const finishPresubmit = () => {
    setPresubmitDone(true);
    setFlowPhase('capture');
    try {
      window.sessionStorage.removeItem(captureSubmissionResumeKey);
    } catch {
      // The saved photo remains safe if session storage is unavailable.
    }
    if (pendingApproval && !showApprovalWaitingPage) {
      setFlowPhase('thankyou');
      setCurrentPageIndex(0);
      // The event has no page of its own for the waiting: the user reads above its last page that the photo was sent (finding U-04).
      notifyCapture('success', sentAndWaiting, { sticky: true });
      return;
    }
    setStep('preview');
  };

  /**
   * Navigate to next page in flow
   * Determines if moving to next custom page, capture, or thank you phase
   */
  const handleNextPage = () => {
    if (flowPhase === 'onboarding') {
      // In onboarding phase
      if (currentPageIndex + 1 < onboardingPages.length) {
        // More onboarding pages
        setCurrentPageIndex(currentPageIndex + 1);
      } else {
        // Move to capture phase
        setFlowPhase('capture');
        enterCaptureStep();
      }
    } else if (flowPhase === 'presubmit') {
      // Pages before preview; the photo is already saved.
      if (currentPageIndex + 1 < presubmitPages.length) {
        setCurrentPageIndex(currentPageIndex + 1);
      } else {
        finishPresubmit();
      }
    } else if (flowPhase === 'thankyou') {
      // In thank you phase
      if (currentPageIndex + 1 < thankYouPages.length) {
        // More thank you pages
        setCurrentPageIndex(currentPageIndex + 1);
      } else {
        finishJourney();
        finalizeSubmissionForEventEnd();
        if (nextPhotoAfterPages) nextPhotoRef.current();
        else handleRestartFlow();
      }
    }
  };

  // The selector is an ordered journey page, not an extra step appended after the pages editor's flow.
  // If it has no available choices, advance it without showing an empty screen.
  useEffect(() => {
    if (flowPhase !== 'onboarding' && flowPhase !== 'presubmit' && flowPhase !== 'thankyou') return;
    const phasePages = flowPhase === 'onboarding' ? onboardingPages : flowPhase === 'presubmit' ? presubmitPages : thankYouPages;
    const page = phasePages[currentPageIndex];
    if (page?.pageId !== DEFAULT_FRAME_MESSAGE_SELECTION_PAGE_ID || asksAnySelection) return;
    if (currentPageIndex + 1 < phasePages.length) {
      setCurrentPageIndex(currentPageIndex + 1);
    } else if (flowPhase === 'onboarding') {
      setFlowPhase('capture');
      if (selectedFrame) setStep('capture-photo');
      else if (frames.length === 0) setStep(nextStep(selectionFrame, choice));
      else setStep(ownLayout && ownLayout.mode !== 'user' ? 'capture-photo' : 'select-frame');
    } else if (flowPhase === 'presubmit') {
      setPresubmitDone(true);
      setFlowPhase('capture');
      setSaveRequested(true);
    } else {
      finishJourney();
      finalizeSubmissionForEventEnd();
      nextPhotoRef.current();
    }
  }, [flowPhase, currentPageIndex, asksAnySelection, onboardingPages, presubmitPages, thankYouPages, selectedFrame, frames.length, selectionFrame, choice, ownLayout, finishJourney, finalizeSubmissionForEventEnd]);
  
  /**
   * Navigate to previous page
   */
  /**
   * Move from sharing to thank you pages
   * Called when user clicks NEXT button after saving
   */
  const handleMoveToThankYou = () => {
    if (hasAnyThankYouPages) {
      // Has thank you pages
      setFlowPhase('thankyou');
      setCurrentPageIndex(0);
    } else {
      // No thank you pages: the guest is ready for the next photo, already known (camera#285 owner default)
      finishJourney();
      finalizeSubmissionForEventEnd();
      nextPhotoRef.current();
    }
  };
  useEffect(() => {
    moveToThankYouRef.current = handleMoveToThankYou;
  });
  
  /**
   * Restart flow from beginning
   * Resets all state and goes back to first page or capture
   */
  /**
   * After a photo and its pages: straight to the camera for the next photo. The guest is already known (the login or email given at the
   * start and the consents accepted stay), so the next photo does not ask again; only an explicit "restart" page of the event starts over
   * from the first page (handleRestartFlow). The default of the guest journey; an event changes it with its own pages.
   */
  function handleNextPhoto() {
    const selectorRunsBeforeCamera = asksAnySelection && frameMessagePageBeforePhoto;
    setCapturedImage(null);
    setCapturedOriginal(null);
    setGalleryTick(false);
    setCompositeImage(null);
    setShareUrl(null);
    setPendingApproval(false);
    setImageDimensions(null);
    setSavedSubmissionId(null);
    setHasFinalizedSubmissionEmail(false);
    setPresubmitDone(false);
    setIsFinalizingSubmission(false);
    // A chosen frame is kept; a generated variant is picked again at the next shutter press.
    // Every photo asks again for the design and the message when the user chooses them; the image is drawn when the camera step opens.
    setSelectedFrame((current) => (current?.generated ? null : current));
    setChoice(NO_CHOICE);
    forgetCaptureSelection(window.sessionStorage, eventId);
    setConfirmedReframe(null);
    setSaveRequested(false);
    setFlowPhase('capture');
    setStep(selectorRunsAfterCamera
      ? 'capture-photo'
      : selectorRunsBeforeCamera
        ? (frames.length > 0 ? 'select-frame' : nextStep(selectionFrame, NO_CHOICE))
        : frames.length > 1 && !selectedFrame
          ? (ownLayout && ownLayout.mode !== 'user' ? 'capture-photo' : 'select-frame')
          : nextStep(selectionFrame, NO_CHOICE));
  }
  useEffect(() => {
    nextPhotoRef.current = handleNextPhoto;
  });

  const handleRestartFlow = () => {
    if (savedSubmissionId) finishJourney();
    clearCaptureNotices();
    // The journey starts again, maybe for somebody else on the same device: nothing of this user is offered.
    setAccount(null);
    setTypedContact(null);
    setChoice(NO_CHOICE);
    setConfirmedReframe(null);
    setSaveRequested(false);
    // Reset capture state
    setCapturedImage(null);
    setCapturedOriginal(null);
    setGalleryTick(false);
    setCompositeImage(null);
    setShareUrl(null);
    setPendingApproval(false);
    setImageDimensions(null);
    
    // CRITICAL: Auto-select frame if 0 or 1 frame available
    // PROHIBITED to show frame selector in these cases
    if (frames.length === 1) {
      setSelectedFrame(frames[0]);
    } else if (frames.length === 0) {
      setSelectedFrame(null);
    } else {
      // Multiple frames: reset selection, will show selector during flow
      setSelectedFrame(null);
    }

    setSavedSubmissionId(null);
    setHasFinalizedSubmissionEmail(false);
    setIsFinalizingSubmission(false);
    
    // Reset flow state
    setCollectedData({ consents: [] });
    setPresubmitDone(false);
    forgetConsents(window.sessionStorage, eventId);
    forgetCaptureSelection(window.sessionStorage, eventId);
    
    // ALWAYS restart from the very beginning
    if (hasAnyOnboardingPages) {
      // Has onboarding pages - start from first onboarding page
      setFlowPhase('onboarding');
      setCurrentPageIndex(0);
    } else {
      // No onboarding - go straight to capture phase
      setFlowPhase('capture');
      enterCaptureStep();
    }
  };

  const busy = saveRequested || isProcessing || isSaving;
  const phasePagesNow = flowPhase === 'onboarding' ? onboardingPages : flowPhase === 'presubmit' ? presubmitPages : thankYouPages;
  const pageNow = phasePagesNow[currentPageIndex];
  // Where the user is, for the browser's Back; nothing while the page is loading or is about to pass over a choice the event does not offer.
  const place = isLoading || resumePending || !event
    ? null
    : flowPhase !== 'capture'
      ? pageNow && (asksAnySelection || pageNow.pageType !== 'frame-message-selection') ? `${flowPhase}:${currentPageIndex}` : null
      : step === 'capture-photo' ? 'camera'
        : step === 'reframe' ? 'reframe'
          : step === 'preview' ? 'sent'
            : capturedOriginal ? 'choice' : 'select';
  const pagesBefore = onboardingPages
    .map((page, index) => (asksAnySelection || page.pageType !== 'frame-message-selection' ? `onboarding:${index}` : ''))
    .filter((entry) => entry && (flowPhase !== 'onboarding' || Number(entry.split(':')[1]) < currentPageIndex));
  /** Shows an earlier place again; false keeps the user here. The photo, the name and the consent stay. */
  const goBackTo = (target: string): boolean => {
    if (busy) return false;
    const [phase, index] = target.split(':');
    if (savedSubmissionId && target !== 'sent' && phase !== 'presubmit' && phase !== 'thankyou') {
      // The photo is already sent: there is nothing to change on it. The pages that still need an answer stay; from the last ones Back means the next photo.
      if (flowPhase === 'presubmit') return false;
      finishJourney();
      finalizeSubmissionForEventEnd();
      handleNextPhoto();
      return true;
    }
    if (index !== undefined) {
      setFlowPhase(phase as typeof flowPhase);
      setCurrentPageIndex(Number(index));
      return true;
    }
    setFlowPhase('capture');
    if (target !== 'sent') {
      // The finished picture is made again from the kept photo.
      setCapturedImage(null);
      setCompositeImage(null);
    }
    setStep(target === 'sent' ? 'preview' : target === 'reframe' ? 'reframe' : target === 'camera' ? 'capture-photo' : 'select-frame');
    return true;
  };
  useJourneyBack(place, pagesBefore, goBackTo);

  if (resumePending) {
    return (
      <div className="app-safe-pad flex min-h-dvh w-full items-center justify-center p-3" role="status" aria-live="polite">
        <div className="text-center">
          <p className="text-lg">{t('event.loading')}</p>
        </div>
      </div>
    );
  }

  // Render custom pages for onboarding or thank-you phases
  if (!isLoading && event && (flowPhase === 'onboarding' || flowPhase === 'presubmit' || flowPhase === 'thankyou')) {
    const phasePages = flowPhase === 'onboarding' ? onboardingPages : flowPhase === 'presubmit' ? presubmitPages : thankYouPages;
    const currentPage = phasePages[currentPageIndex];
    
    if (!currentPage) {
      // No current page, move to appropriate phase
      if (flowPhase === 'onboarding') {
        setFlowPhase('capture');
        enterCaptureStep();
      } else if (flowPhase === 'presubmit') {
        finishPresubmit();
      } else {
        // The last page of the journey is done: ready for the next photo, not back at the login (owner default)
        finishJourney();
        finalizeSubmissionForEventEnd();
        handleNextPhoto();
      }
      return (
        <div className="app-safe-pad flex min-h-dvh w-full items-center justify-center p-3" role="status" aria-live="polite">
          <div className="text-center">
            <p className="text-lg">{t('event.loading')}</p>
          </div>
        </div>
      );
    }
    
    // Render page based on type. The journey pages cannot be pinch-zoomed (the consent page can, it is for reading): lib/capture/page-lock.ts.
    const pageNode = ((): ReactNode => {
    switch (currentPage.pageType) {
      case 'who-are-you':
        return (
          <WhoAreYouPage
            key={currentPage.pageId}
            initialData={typedContact ?? collectedData.userInfo ?? account ?? undefined}
            onEdit={setTypedContact}
            config={{
              title: currentPage.config.title,
              description: currentPage.config.description,
              nameLabel: own(['login.nameLabelEditor', 'login.nameLabel'], currentPage.config.nameLabel),
              emailLabel: own(['login.emailLabelEditor', 'login.emailLabel'], currentPage.config.emailLabel),
              buttonText: currentPage.config.buttonText,
              namePlaceholder: currentPage.config.namePlaceholder,
              emailPlaceholder: currentPage.config.emailPlaceholder,
              enableSSOLogin: currentPage.config.enableSSOLogin,
              enablePseudoReg: currentPage.config.enablePseudoReg,
              ssoButtonText: currentPage.config.ssoButtonText,
              pseudoFormTitle: currentPage.config.pseudoFormTitle,
            }}
            logoUrl={onboardingLogoUrl}
            brandColor={event.brandColor}
            brandBorderColor={event.brandBorderColor}
            buttonSize={eventButtonSize}
            eventId={eventId}
            pageIndex={currentPageIndex}
            pageId={currentPage.pageId}
            capturePhase={flowPhase === 'presubmit' ? 'presubmit' : 'onboarding'}
            captureSubmissionId={flowPhase === 'presubmit' ? savedSubmissionId : null}
            captureSourceSlug={sourceLinkSlug}
            onBeforeSocialLogin={flowPhase === 'presubmit' ? prepareCaptureForSocialLogin : undefined}
            onDraftChange={flowPhase === 'presubmit' ? updateSubmissionContactDraft : undefined}
            onNext={handleWhoAreYouComplete}
            acceptance={
              acceptanceBox
                ? (() => {
                    const items = shownCheckboxes(consentCheckboxes(acceptanceBox.config)).filter((item) => item.kind !== 'marketing');
                    if (items.length === 0) return undefined;
                    const sentence = acceptanceSentence(items, language, uiTexts);
                    return {
                      sentence,
                      required: event.effectiveAcceptanceRequired !== false,
                      checked: collectedData.consents.some((record) => record.pageId === acceptanceBox.pageId && record.kind !== 'marketing' && record.accepted),
                      onChange: (checked: boolean) => handleAcceptanceChange(acceptanceBox, checked, sentenceText(sentence)),
                    };
                  })()
                : undefined
            }
            marketingOptIn={
              acceptanceBox
                ? (() => {
                    const item = shownCheckboxes(consentCheckboxes(acceptanceBox.config)).find((checkbox) => checkbox.kind === 'marketing');
                    if (!item) return undefined;
                    return {
                      text: item.text,
                      checked: collectedData.consents.some((record) => record.pageId === acceptanceBox.pageId && record.kind === 'marketing' && record.accepted),
                      onChange: (checked: boolean) => handleMarketingOptInChange(acceptanceBox, item, checked),
                    };
                  })()
                : undefined
            }
          />
        );
      
      case 'accept':
        return (
          <AcceptPage
            key={currentPage.pageId}
            initialChecked={tickedBefore(currentPage)}
            config={{
              title: currentPage.config.title,
              description: currentPage.config.description,
              checkboxText: currentPage.config.checkboxText || '',
              checkboxes: currentPage.config.checkboxes,
              buttonText: currentPage.config.buttonText,
            }}
            pageId={currentPage.pageId}
            logoUrl={onboardingLogoUrl}
            brandColor={event.brandColor}
            brandBorderColor={event.brandBorderColor}
            buttonSize={eventButtonSize}
            onNext={(data) => handleConsentComplete(currentPage, data)}
          />
        );

      case 'cta':
        return (
          <CTAPage
            key={currentPage.pageId}
            onNextPhoto={flowPhase === 'onboarding' ? undefined : () => {
              finishJourney();
              finalizeSubmissionForEventEnd();
              clearCaptureNotices();
              handleNextPhoto();
            }}
            config={{
              title: currentPage.config.title,
              description: currentPage.config.description,
              checkboxText: currentPage.config.checkboxText || '',
              buttonText: currentPage.config.buttonText,
              hasButton: currentPage.config.hasButton,
              visitButtonText: currentPage.config.visitButtonText,
              redirectingText: currentPage.config.redirectingText,
              backgroundImageUrl: currentPage.config.backgroundImageUrl,
              hideTexts: currentPage.config.hideTexts,
              hideButtons: currentPage.config.hideButtons,
              hideVisitButton: currentPage.config.hideVisitButton,
              pictureLink: currentPage.config.pictureLink,
              buttonColor: currentPage.config.buttonColor,
              buttonTextColor: currentPage.config.buttonTextColor,
              buttonBorderColor: currentPage.config.buttonBorderColor,
            }}
            pageId={currentPage.pageId}
            logoUrl={onboardingLogoUrl}
            brandColor={event.brandColor}
            brandBorderColor={event.brandBorderColor}
            buttonSize={eventButtonSize}
            submissionId={savedSubmissionId ?? undefined}
            lookupKey={savedLookup?.submissionId === savedSubmissionId ? savedLookup?.key : undefined}
            onNext={(data) => handleConsentComplete(currentPage, data)}
          />
        );

      case 'welcome':
        return (
          <WelcomePage
            config={{
              title: currentPage.config.title,
              buttonText: currentPage.config.buttonText,
              backgroundImageUrl: currentPage.config.backgroundImageUrl,
              bottomImageUrl: currentPage.config.bottomImageUrl,
              cornerImageUrl: currentPage.config.cornerImageUrl,
              // A picture set on the page is the page's own and wins; otherwise the page follows the one drawn from the default slideshow.
              screenImageUrl: welcomeScreenImage(currentPage.config.screenImageUrl, event?.welcomeScreen),
              screenImageAlt: currentPage.config.screenImageAlt,
              welcomeElements: currentPage.config.welcomeElements,
              eventWelcomeScreenUrl: event?.welcomeScreen?.url,
              buttonColor: currentPage.config.buttonColor,
              buttonTextColor: currentPage.config.buttonTextColor,
              buttonBorderColor: currentPage.config.buttonBorderColor,
            }}
            onNext={handleNextPage}
          />
        );

      case 'frame-message-selection':
        return (
          <FrameMessageSelectionPage
            frames={frames}
            asksFrame={asksFrame}
            asksLayout={asksLayout}
            asksMessage={asksMessage}
            selectedFrameId={selectedFrame?.frameId ?? null}
            selectedLayoutId={choice.layoutId}
            selectedMessageIndex={choice.messageIndex}
            layoutChoices={layoutChoices}
            messageChoices={messageChoices}
            tiles={event.frameSelectionTiles}
            logoUrl={onboardingLogoUrl}
            brandColor={event.brandColor}
            layoutName={(id) => event.frames?.find((assignment) => assignment.frameId === id)?.frameDetails?.name || t('flow.selectLayout.title')}
            title={t('flow.selectFrameMessage.title')}
            frameHeading={t('flow.selectFrame.title')}
            layoutHeading={t('flow.selectLayout.title')}
            messageHeading={t('flow.selectMessage.title')}
            generatedLayoutName={t('flow.selectLayout.generated')}
            chooseFrameFirst={t('flow.selectFrameMessage.chooseFrameFirst')}
            continueText={t('flow.selectFrameMessage.continue')}
            continueDisabled={!selectionComplete}
            buttonSize={eventButtonSize}
            onFrameSelect={handleFrameSelect}
            onLayoutSelect={handleLayoutSelect}
            onMessageSelect={handleMessageSelect}
            onContinue={handleNextPage}
          />
        );

      case 'restart':
        return (
          <RestartPage
            config={{
              title: currentPage.config.title,
              description: currentPage.config.description,
              buttonText: currentPage.config.buttonText,
              restartButtonText: currentPage.config.restartButtonText,
            }}
            logoUrl={onboardingLogoUrl}
            brandColor={event.brandColor}
            brandBorderColor={event.brandBorderColor}
            buttonSize={eventButtonSize}
            onRestart={() => {
              finalizeSubmissionForEventEnd();
              handleRestartFlow();
            }}
          />
        );
      
      default:
        // Unknown page type or 'take-photo' (shouldn't happen)
        if (flowPhase === 'onboarding') {
          setFlowPhase('capture');
        } else if (flowPhase === 'presubmit') {
          finishPresubmit();
        } else {
          finalizeSubmissionForEventEnd();
          handleRestartFlow();
        }
        return null;
    }
    })();
    if (pageNode && phasePageLock(currentPage.pageType) === 'zoom') {
      return (
        <>
          <AppShellLock zoomOnly />
          {pageNode}
        </>
      );
    }
    return pageNode;
  }
  
  if (isLoading) {
    return (
      <div className="flex min-h-dvh items-center justify-center bg-transparent">
        <div className="text-center">
          {loadingLogoUrl ? (
            <div className="relative mx-auto mb-8 h-64 w-full max-w-md">
              <Image
                src={loadingLogoUrl}
                alt={t('common.eventLogo')}
                fill
                unoptimized
                className="object-contain"
              />
            </div>
          ) : null}
          <p className=" text-2xl">{t('capture.loading')}</p>
        </div>
      </div>
    );
  }

  if (!event) {
    return (
      <div className="flex min-h-dvh items-center justify-center bg-transparent p-4">
        <div className="text-center max-w-md">
          <h2 className="text-2xl font-bold  mb-2">
            {t('event.notFound.title')}
          </h2>
          <p className="">
            {t('event.notFound.text')}
          </p>
        </div>
      </div>
    );
  }

  const journeyTestText = (source: string) => adminJourneyPublicationText(source, language) ?? source;
  const exitJourneyTest = async () => {
    if (endingJourneyTest) return;
    setEndingJourneyTest(true);
    setJourneyTestError(null);
    try {
      const response = await fetch('/api/experience-journey-test', { method: 'DELETE', cache: 'no-store' });
      if (!response.ok) throw new Error('Failed to fetch');
      window.location.replace(`/capture/${encodeURIComponent(eventId)}`);
    } catch {
      setJourneyTestError(errorText(language, 'Failed to fetch'));
      setEndingJourneyTest(false);
    }
  };

  return (
    <div className="app-safe-area fixed inset-0 flex flex-col landscape:flex-row bg-transparent">
      <AppShellLock />
      {event.journeyTest ? (
        <div className="z-[80] mx-3 mt-3 flex shrink-0 items-start justify-between gap-4 rounded-xl border-2 border-amber-600 bg-amber-50 px-4 py-3 text-slate-950 shadow-lg dark:border-amber-400 dark:bg-amber-950 dark:text-white landscape:mx-2 landscape:mt-2" role="alert">
          <div className="min-w-0">
            <p className="font-bold">{journeyTestText('Live journey test')} · {event.journeyTest.name}</p>
            <p className="mt-1 text-sm">{journeyTestText('Real event: submissions are stored and follow this event’s consent, vetting, publishing and e-mail settings.')}</p>
            {journeyTestError ? <p className="mt-1 text-sm font-semibold" role="status">{journeyTestError}</p> : null}
          </div>
          <button type="button" className="shrink-0 rounded-lg border-2 border-amber-800 px-4 py-2 font-semibold focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-slate-950 disabled:opacity-60 dark:border-amber-200 dark:focus-visible:outline-white" onClick={() => void exitJourneyTest()} disabled={endingJourneyTest}>
            {endingJourneyTest ? t('capture.loading') : journeyTestText('Exit test')}
          </button>
        </div>
      ) : null}
      {tourEnabled ? (
        <>
          <TourOverlay controller={selectFrameTour} />
          <TourOverlay controller={photoTour} />
          <TourOverlay controller={previewTour} />
        </>
      ) : null}
      {/* Combined Header and Progress Steps - Hide after save */}
      {!shareUrl && (
        <div className="flex-shrink-0 px-4 py-3 landscape:w-auto landscape:h-full landscape:py-4 landscape:px-2">
          <div className="  rounded-lg shadow-md p-3 landscape:h-full landscape:flex landscape:flex-col landscape:justify-center landscape:writing-mode-vertical">
            {/* Event Info */}
            <div className={`text-center ${step === 'reframe' ? 'mb-1' : 'mb-3'} landscape:mb-6 landscape:[writing-mode:vertical-lr] landscape:rotate-180`}>
              {event.showLogo && event.logoUrl && step !== 'reframe' && (
                <div className="relative mx-auto mb-2 h-16 w-16">
                  <Image
                    src={event.logoUrl}
                    alt={t('common.eventLogo')}
                    fill
                    unoptimized
                    className="object-contain"
                  />
                </div>
              )}
              {event.partnerName && step !== 'reframe' && (
                <p className="text-xs  ">
                  {event.partnerName}
                </p>
              )}
              <h1 className="text-base font-bold  ">
                {event.name}
              </h1>
              {tourEnabled && (step === 'select-frame' || step === 'capture-photo') && (
                <div className="mt-2 flex justify-center landscape:hidden">
                  <TourReplayButton
                    tourId={step === 'select-frame' ? 'capture:select-frame:v1' : 'capture:photo:v1'}
                    controller={step === 'select-frame' ? selectFrameTour : photoTour}
                    label={t('tour.show')}
                  />
                </div>
              )}
            </div>
            {/* Progress Steps - Hide in landscape for camera */}
            <div
              className={`flex items-center justify-center gap-2 landscape:flex-col landscape:gap-4 landscape:hidden ${
                step === 'preview' || step === 'reframe' ? '[@media(max-height:700px)]:hidden' : ''
              }`}
            >
              {/* Frame and message choices share one page before the photo. */}
              {progressSteps.map((entry, position) => (
                <Fragment key={entry.id}>
                  {position > 0 && <div className="w-4 h-0.5  "></div>}
                  <div className="flex flex-col items-center">
                    <div className="w-8 h-8 rounded-full flex items-center justify-center font-bold text-sm" data-step-mark data-active={entry.steps.includes(activeProgressStep) || undefined}>
                      {position + 1}
                    </div>
                    <p className={`text-xs text-center mt-1 ${entry.steps.includes(activeProgressStep) ? 'font-bold' : 'font-medium'}`} aria-current={entry.steps.includes(activeProgressStep) ? 'step' : undefined}>
                      {entry.label}
                    </p>
                  </div>
                </Fragment>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* Content Area - Scrollable */}
      <div
        className={`min-h-0 flex-1 ${step === 'reframe' ? '' : 'px-4 pb-4'} ${
          step === 'preview'
            ? 'overflow-hidden'
            : step !== 'capture-photo'
              ? 'overflow-y-auto overflow-x-hidden'
            : 'overflow-y-auto overflow-x-hidden landscape:overflow-x-auto landscape:overflow-y-hidden'
        }`}
      >
        {/* Frame and message choices share one page. A section appears only when the event offers a real choice. */}
        {(step === 'select-frame' || step === 'select-layout' || step === 'select-message') && asksAnySelection ? (
          <div className="mx-auto flex min-h-full w-full max-w-6xl flex-col gap-6 p-4">
            <h2 className="text-center text-lg font-bold">{t(asksMessage ? (asksFrame || asksLayout ? 'flow.selectFrameMessage.title' : 'flow.selectMessage.title') : asksLayout ? 'flow.selectLayout.title' : 'flow.selectFrame.title')}</h2>
            {asksFrame ? (
              <section aria-labelledby="capture-frame-heading">
                <h3 id="capture-frame-heading" className={asksLayout || asksMessage ? 'mb-3 text-center text-base font-semibold' : 'sr-only'}>{t('flow.selectFrame.title')}</h3>
                <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4" data-tour-id="capture-frame-grid">
                  {frames.map((frame) => {
                    const tile = event?.frameSelectionTiles?.[frame.frameId] ?? frame.tileStyle;
                    return (
                      <button
                        key={frame.frameId}
                        type="button"
                        onClick={() => handleFrameSelect(frame)}
                        aria-pressed={chosenFrameId === frame.frameId}
                        className="aspect-square overflow-hidden rounded-xl border-2 transition-all"
                        style={{ backgroundColor: tile?.color || undefined, borderColor: chosenFrameId === frame.frameId ? 'var(--event-control-accent, var(--mantine-color-blue-6))' : undefined }}
                        data-frame-choice
                      >
                        {tile?.imageUrl ? (
                          <Image src={tile.imageUrl} alt={frame.name} width={600} height={600} unoptimized className="h-full w-full object-cover" />
                        ) : (
                          <span className="flex h-full w-full items-center justify-center p-3 text-center font-semibold">{frame.name}</span>
                        )}
                      </button>
                    );
                  })}
                </div>
              </section>
            ) : null}
            {asksLayout ? (
              <section aria-labelledby="capture-layout-heading">
                <h3 id="capture-layout-heading" className={asksFrame || asksMessage ? 'mb-3 text-center text-base font-semibold' : 'sr-only'}>{t('flow.selectLayout.title')}</h3>
                <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4" data-tour-id="capture-layout-grid">
                  {layoutChoices.map((variant) => {
                    const id = layoutIdOf(variant);
                    const tile = event?.frameSelectionTiles?.[id];
                    const layoutName = id === 'generated'
                      ? t('flow.selectLayout.generated')
                      : event?.frames?.find((assignment) => assignment.frameId === id)?.frameDetails?.name || t('flow.selectLayout.title');
                    return (
                      <button
                        key={id}
                        type="button"
                        onClick={() => handleLayoutSelect(variant)}
                        aria-pressed={choice.layoutId === id}
                        aria-label={layoutName}
                        className="aspect-square overflow-hidden rounded-xl border-2 transition-all"
                        style={{ backgroundColor: tile?.color || undefined, borderColor: choice.layoutId === id ? 'var(--event-control-accent, var(--mantine-color-blue-6))' : undefined }}
                        data-layout-choice
                      >
                        {tile?.imageUrl ? (
                          <Image src={tile.imageUrl} alt="" width={600} height={600} unoptimized className="h-full w-full object-cover" />
                        ) : (
                          <span className="flex h-full w-full items-center justify-center p-3 text-center font-semibold">{layoutName}</span>
                        )}
                      </button>
                    );
                  })}
                </div>
              </section>
            ) : null}
            {asksMessage ? (
              <section aria-labelledby="capture-message-heading">
                <h3 id="capture-message-heading" className={asksFrame || asksLayout ? 'mb-3 text-center text-base font-semibold' : 'sr-only'}>{t('flow.selectMessage.title')}</h3>
                {messageChoices.length > 0 ? (
                  <div className="grid w-full grid-cols-1 gap-3" data-tour-id="capture-message-grid">
                    {messageChoices.map((variant) => (
                      <Button
                        key={variant.index}
                        type="button"
                        onClick={() => handleMessageSelect(variant)}
                        aria-pressed={choice.messageIndex === variant.index}
                        variant={choice.messageIndex === variant.index ? 'filled' : 'light'}
                        size={eventButtonSize}
                        radius="xl"
                        fullWidth
                        className="min-h-16 w-full whitespace-normal px-5 py-4 text-center leading-tight"
                        classNames={{ label: 'w-full justify-center whitespace-normal' }}
                        data-message-choice
                      >
                        {variant.message}
                      </Button>
                    ))}
                  </div>
                ) : (
                  <p className="text-center text-sm">{t('flow.selectFrameMessage.chooseFrameFirst')}</p>
                )}
              </section>
            ) : null}
            <div className="flex justify-center" data-stage-actions="page">
              <Button type="button" size={eventButtonSize} radius="md" onClick={handleChoiceDone} disabled={!selectionComplete}>
                {t('flow.selectFrameMessage.continue')}
              </Button>
            </div>
          </div>
        ) : null}

        {/* Step 2: Photo Capture - Fullscreen */}
        {step === 'capture-photo' && (
          <div className="app-safe-area fixed inset-0 z-40 flex flex-col">
            <div className="flex-1 flex items-center justify-center p-4 min-h-0">
              {captureMethod === 'system' ? (
                // Every touch device takes the photo with its own camera: the camera's full still, the same everywhere.
                <SystemCameraCapture
                  onCapture={handleCameraCapture}
                  promptTitle={cameraPromptTitle}
                  promptDescription={cameraPromptDescription}
                  captureButtonColor={event?.brandColor || CAMERA_DEFAULT_BRAND_COLOR}
                  buttonSize={eventButtonSize}
                />
              ) : captureMethod ? (
                <CameraCapture
                  // A desktop webcam: the live view takes a real still where the browser can, else the video frame. The
                  // reframe step crops it to the frame and compositeImageWithFrame adds the overlay afterwards.
                  onCapture={handleCameraCapture}
                  frameWidth={selectedFrame?.width || generatedFrame?.width || 1920}
                  frameHeight={selectedFrame?.height || generatedFrame?.height || 1080}
                  previewAspectWidthOverHeight={captureAspect}
                  territories={liveTerritories}
                  silhouetteUrl={selectedFrame?.generated ? null : silhouetteUrl}
                  captureButtonColor={event?.brandColor || CAMERA_DEFAULT_BRAND_COLOR}
                  captureButtonBorderColor={event?.brandBorderColor || CAMERA_DEFAULT_BRAND_BORDER_COLOR}
                  promptTitle={cameraPromptTitle}
                  promptDescription={cameraPromptDescription}
                  buttonSize={eventButtonSize}
                  stillCapture={captureMethod === 'still'}
                  viewControls={captureViews}
                  autoStart={false}
                />
              ) : (
                <div className="flex h-full w-full items-center justify-center p-6 text-center" role="status" aria-live="polite">
                  <p className="text-lg">{t('event.loading')}</p>
                </div>
              )}
            </div>
            {capturedOriginal ? (
              // Back brought the user here: the photo they took is still there (finding U-08).
              <div className="flex justify-center px-4 pb-4">
                <Button type="button" variant="light" size={eventButtonSize} onClick={() => setStep(selectorRunsAfterCamera ? 'select-frame' : 'reframe')}>
                  {t('camera.keepPhoto')}
                </Button>
              </div>
            ) : null}
          </div>
        )}

        {/* Step 2b: Reframe - move and zoom the whole camera image inside the frame */}
        {step === 'reframe' && capturedOriginal && (
          <div className="flex h-full flex-col">
            <ReframeStep
              capture={capturedOriginal}
              frameAspect={captureAspect}
              // The dark area of the design: territories for a generated frame or one with a message area, the silhouette of an own frame (camera#265, lib/frame/dark-area.ts).
              frameImageUrl={darkArea}
              territories={selectedFrame?.generated?.territories}
              permissions={{ zoomOut: takePhotoConfig?.allowZoomOut !== false, zoomIn: takePhotoConfig?.allowZoomIn !== false, pan: takePhotoConfig?.allowPan !== false }}
              buttonSize={eventButtonSize}
              onDone={handleReframeDone}
              onRetake={handleReframeRetake}
              busy={saveRequested || isProcessing || isSaving}
              busyLabel={isSaving ? t('reframe.uploading') : undefined}
            >
              {asksGallery ? (
                <Checkbox
                  checked={galleryTick}
                  onChange={(changed) => setGalleryTick(changed.currentTarget.checked)}
                  // The wording is the Dictionary's; a required permission has its own sentence, which does not say "optional" (issue 558).
                  label={t(galleryRequired ? 'share.publicGalleryConsentRequired' : 'share.publicGalleryConsent')}
                  description={t(galleryRequired ? 'share.publicGalleryConsentHelpRequired' : 'share.publicGalleryConsentHelp')}
                  {...(galleryRequired ? { required: true } : {})}
                  disabled={saveRequested || isProcessing || isSaving}
                  data-gallery-consent
                />
              ) : null}
              {vetted && (
                <p className="text-center text-sm" data-pending-notice>
                  {pendingPreviewNotice}
                </p>
              )}
            </ReframeStep>
          </div>
        )}

        {/* Step 3: Preview */}
        {step === 'preview' && compositeImage && (
          <div className="h-full w-full py-2">
            <div className={PREVIEW_ROW_CLASS}>
              {/* The image takes the space the actions leave; it is never scrolled past (camera#222). On a large landscape window its box has the photo's shape (issue 619, components/capture/preview-layout.ts). */}
              <div className={PREVIEW_PICTURE_CLASS} style={{ '--preview-aspect': String(previewAspect) } as CSSProperties}>
                {vetted ? (
                  <PendingPhotoPreview
                    photoUrl={compositeImage}
                    aspect={previewAspect}
                    territories={selectedFrame?.generated?.territories}
                    silhouetteUrl={selectedFrame?.generated ? null : silhouetteUrl}
                    alt={t('flow.alt.territories')}
                  />
                ) : (
                  <Image
                    src={compositeImage}
                    alt={t('flow.alt.final')}
                    fill
                    unoptimized
                    className="object-contain"
                  />
                )}
              </div>

              {pendingApproval && (
                <div className={PREVIEW_PANEL_CLASS}>
                  <ShareOverlay
                    title={pendingTitle}
                    shareCaption={shareCaptionForSocial}
                    buttonSize={eventButtonSize}
                    nextButtonText={shareNextButtonText}
                    completionMessage={sentAndWaiting}
                    onNext={handleMoveToThankYou}
                    showShareActions={false}
                    stageStatus="complete"
                    overlay={false}
                  />
                </div>
              )}

              {shareUrl && showSharePage && (
                <div className={PREVIEW_PANEL_CLASS}>
                  <ShareOverlay
                    shareUrl={shareUrl}
                    title={shareScreenTitle}
                    copyButtonText={shareCopyLinkButtonText}
                    viewPhotoButtonText={shareViewPhotoButtonText}
                    suggestedMessageLabel={shareSuggestedMessageLabel}
                    shareCaption={shareCaptionForSocial}
                    buttonSize={eventButtonSize}
                    nextButtonText={shareNextButtonText}
                    onCopyLink={handleCopyLink}
                    onShareSocial={handleShareSocial}
                    onNext={handleMoveToThankYou}
                    overlay={false}
                  />
                  {tourEnabled ? (
                    <div className="mt-2 flex justify-center">
                      <TourReplayButton tourId="capture:preview:v1" controller={previewTour} label={t('tour.show')} />
                    </div>
                  ) : null}
                </div>
              )}

              {shareUrl && !showSharePage && (
                <div className={PREVIEW_PANEL_CLASS}>
                  <ShareOverlay
                    title={t('flow.saved')}
                    shareCaption={shareCaptionForSocial}
                    buttonSize={eventButtonSize}
                    nextButtonText={shareNextButtonText}
                    completionMessage={skipShareMessage}
                    onNext={handleMoveToThankYou}
                    showShareActions={false}
                    overlay={false}
                  />
                </div>
              )}
            </div>
          </div>
        )}

      </div>

      {/* Processing: one card in the colours of the event over a veil in its page colour (components/capture/ProcessingOverlay.tsx) */}
      {(isProcessing || isSaving) && (
        <ProcessingOverlay
          message={isSaving ? t('flow.overlay.saving') : vetted ? t('flow.overlay.preparing') : t('flow.overlay.frame')}
          logoUrl={event?.showLogo && event?.logoUrl ? event.logoUrl : null}
          logoAlt={t('common.eventLogo')}
        />
      )}
    </div>
  );
}
