'use client';

import {
  DEPARTMENTS,
  DEPARTMENT_LABELS,
  type AuthUser,
  type Department,
  type DraftStatus,
  type MessageChannel,
} from '@one-inbox/shared';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
  type FormEvent,
} from 'react';
import {
  apiFetch,
  ApiRequestError,
  formatDateTime,
  notifyDraftsUpdated,
  UnauthorizedError,
  type InboxMessageDraftChip,
  type InboxMessageItem,
} from '../lib/api';
import {
  formatSecondsClock,
  MAX_MEDIA_BYTES,
  resizeImageToJpeg,
  transcodeAudioTo16kMonoWav,
} from '../lib/media';
import { SAMPLE_MESSAGES } from '../lib/samples';
import { Spinner, StatusBadge } from './status-badge';

type StatusFilter = 'all' | DraftStatus;
type ComposeTab = 'text' | 'voice' | 'image';

const MAX_RECORD_SECONDS = 90;

const STATUS_TABS: Array<{ value: StatusFilter; label: string }> = [
  { value: 'all', label: 'All' },
  { value: 'needs_answer', label: 'Needs answer' },
  { value: 'pending', label: 'Pending' },
  { value: 'approved', label: 'Approved' },
  { value: 'rejected', label: 'Rejected' },
];

function ChannelIcon({ channel }: { channel: MessageChannel }) {
  switch (channel) {
    case 'whatsapp':
      return (
        <span
          title="WhatsApp"
          className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-emerald-50 text-emerald-700"
        >
          <svg
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.75"
            className="h-4 w-4"
            aria-hidden="true"
          >
            <path d="M21 11.5a8.38 8.38 0 0 1-.9 3.8 8.5 8.5 0 0 1-7.6 4.7 8.38 8.38 0 0 1-3.8-.9L3 21l1.9-5.7a8.38 8.38 0 0 1-.9-3.8 8.5 8.5 0 0 1 4.7-7.6 8.38 8.38 0 0 1 3.8-.9h.5a8.48 8.48 0 0 1 8 8v.5Z" />
          </svg>
        </span>
      );
    case 'sms':
      return (
        <span
          title="SMS"
          className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-blue-50 text-blue-700"
        >
          <svg
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.75"
            className="h-4 w-4"
            aria-hidden="true"
          >
            <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" />
          </svg>
        </span>
      );
    case 'email':
      return (
        <span
          title="Email"
          className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-slate-100 text-slate-700"
        >
          <svg
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.75"
            className="h-4 w-4"
            aria-hidden="true"
          >
            <rect x="2" y="4" width="20" height="16" rx="2" />
            <path d="m22 7-8.97 5.7a1.94 1.94 0 0 1-2.06 0L2 7" />
          </svg>
        </span>
      );
    case 'voice':
      return (
        <span
          title="Voice"
          className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-purple-50 text-purple-700"
        >
          <svg
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.75"
            className="h-4 w-4"
            aria-hidden="true"
          >
            <path d="M12 2a3 3 0 0 0-3 3v7a3 3 0 0 0 6 0V5a3 3 0 0 0-3-3Z" />
            <path d="M19 10v2a7 7 0 0 1-14 0v-2" />
            <line x1="12" y1="19" x2="12" y2="22" />
          </svg>
        </span>
      );
    case 'image':
      return (
        <span
          title="Image"
          className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-amber-50 text-amber-700"
        >
          <svg
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.75"
            className="h-4 w-4"
            aria-hidden="true"
          >
            <rect x="3" y="3" width="18" height="18" rx="2" />
            <circle cx="9" cy="9" r="2" />
            <path d="m21 15-3.086-3.086a2 2 0 0 0-2.828 0L6 21" />
          </svg>
        </span>
      );
  }
}

export function InboxView({ user }: { user: AuthUser }) {
  const router = useRouter();
  const [composeTab, setComposeTab] = useState<ComposeTab>('text');

  // Shared sender + text tab state
  const [channel, setChannel] = useState<'whatsapp' | 'sms' | 'email'>(
    'whatsapp',
  );
  const [sender, setSender] = useState('');
  const [text, setText] = useState('');

  // Voice tab state
  const [recording, setRecording] = useState(false);
  const [recordSeconds, setRecordSeconds] = useState(0);
  const [preparingVoice, setPreparingVoice] = useState(false);
  const [voiceFile, setVoiceFile] = useState<File | null>(null);
  const [voicePreviewUrl, setVoicePreviewUrl] = useState<string | null>(null);
  const [voiceCaption, setVoiceCaption] = useState('');
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const audioChunksRef = useRef<Blob[]>([]);
  const recordTimerRef = useRef<number | null>(null);
  const voiceFileInputRef = useRef<HTMLInputElement | null>(null);

  // Image tab state
  const [preparingImage, setPreparingImage] = useState(false);
  const [imageFile, setImageFile] = useState<File | null>(null);
  const [imagePreviewUrl, setImagePreviewUrl] = useState<string | null>(null);
  const [imageCaption, setImageCaption] = useState('');
  const imageFileInputRef = useRef<HTMLInputElement | null>(null);

  // Submit & list state
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [createdDrafts, setCreatedDrafts] = useState<
    InboxMessageDraftChip[] | null
  >(null);

  const [messages, setMessages] = useState<InboxMessageItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');
  const [departmentFilter, setDepartmentFilter] = useState<'all' | Department>(
    'all',
  );
  const [retryingMessageId, setRetryingMessageId] = useState<number | null>(
    null,
  );
  const [retryErrors, setRetryErrors] = useState<Record<number, string>>({});

  useEffect(() => {
    return () => {
      if (voicePreviewUrl) URL.revokeObjectURL(voicePreviewUrl);
    };
  }, [voicePreviewUrl]);

  useEffect(() => {
    return () => {
      if (imagePreviewUrl) URL.revokeObjectURL(imagePreviewUrl);
    };
  }, [imagePreviewUrl]);

  useEffect(() => {
    return () => {
      if (recordTimerRef.current) window.clearInterval(recordTimerRef.current);
      if (mediaStreamRef.current) {
        for (const track of mediaStreamRef.current.getTracks()) track.stop();
      }
    };
  }, []);

  const fetchMessages = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const data = await apiFetch<InboxMessageItem[]>('/inbox/messages');
      setMessages(data);
    } catch (err) {
      if (err instanceof UnauthorizedError) {
        router.replace('/login');
        router.refresh();
        return;
      }
      setLoadError(
        err instanceof Error ? err.message : 'Failed to load inbox messages.',
      );
    } finally {
      setLoading(false);
    }
  }, [router]);

  useEffect(() => {
    void fetchMessages();
  }, [fetchMessages]);

  function clearVoiceSelection() {
    if (voicePreviewUrl) URL.revokeObjectURL(voicePreviewUrl);
    setVoicePreviewUrl(null);
    setVoiceFile(null);
    if (voiceFileInputRef.current) voiceFileInputRef.current.value = '';
  }

  function clearImageSelection() {
    if (imagePreviewUrl) URL.revokeObjectURL(imagePreviewUrl);
    setImagePreviewUrl(null);
    setImageFile(null);
    if (imageFileInputRef.current) imageFileInputRef.current.value = '';
  }

  async function prepareAndSetVoice(blob: Blob, baseName: string) {
    setPreparingVoice(true);
    setSubmitError(null);
    clearVoiceSelection();
    try {
      const wavFile = await transcodeAudioTo16kMonoWav(blob, baseName);
      if (wavFile.size > MAX_MEDIA_BYTES) {
        setSubmitError('Audio file exceeds the 4 MB limit.');
        return;
      }
      const url = URL.createObjectURL(wavFile);
      setVoiceFile(wavFile);
      setVoicePreviewUrl(url);
    } catch (err) {
      setSubmitError(
        err instanceof Error ? err.message : 'Failed to encode audio to WAV.',
      );
    } finally {
      setPreparingVoice(false);
    }
  }

  const stopRecording = useCallback(() => {
    if (recordTimerRef.current) {
      window.clearInterval(recordTimerRef.current);
      recordTimerRef.current = null;
    }
    const recorder = mediaRecorderRef.current;
    if (recorder && recorder.state !== 'inactive') {
      recorder.stop();
    }
    setRecording(false);
  }, []);

  async function startRecording() {
    setSubmitError(null);
    setCreatedDrafts(null);
    clearVoiceSelection();

    if (
      typeof navigator === 'undefined' ||
      !navigator.mediaDevices?.getUserMedia ||
      typeof MediaRecorder === 'undefined'
    ) {
      setSubmitError(
        'Audio recording is not supported in this browser. Use the file picker instead.',
      );
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      mediaStreamRef.current = stream;
      const recorder = new MediaRecorder(stream);
      mediaRecorderRef.current = recorder;
      audioChunksRef.current = [];
      setRecordSeconds(0);

      recorder.ondataavailable = (ev) => {
        if (ev.data.size > 0) {
          audioChunksRef.current.push(ev.data);
        }
      };

      recorder.onstop = () => {
        for (const track of stream.getTracks()) track.stop();
        mediaStreamRef.current = null;
        const mime = recorder.mimeType || 'audio/webm';
        const recordedBlob = new Blob(audioChunksRef.current, { type: mime });
        audioChunksRef.current = [];
        if (recordedBlob.size > 0) {
          void prepareAndSetVoice(recordedBlob, 'voice-recording');
        }
      };

      recorder.start();
      setRecording(true);

      recordTimerRef.current = window.setInterval(() => {
        setRecordSeconds((prev) => {
          const next = prev + 1;
          if (next >= MAX_RECORD_SECONDS) {
            stopRecording();
          }
          return next;
        });
      }, 1000);
    } catch (err) {
      const errName = err instanceof DOMException ? err.name : '';
      if (
        errName === 'NotAllowedError' ||
        errName === 'PermissionDeniedError'
      ) {
        setSubmitError(
          'Microphone permission was denied. Allow microphone access in browser settings or upload an audio file.',
        );
      } else {
        setSubmitError(
          err instanceof Error
            ? err.message
            : 'Unable to access microphone.',
        );
      }
      setRecording(false);
    }
  }

  async function handleVoiceFileChange(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    if (!file) return;
    setSubmitError(null);
    setCreatedDrafts(null);
    await prepareAndSetVoice(file, file.name);
  }

  async function handleImageFileChange(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    if (!file) return;
    setSubmitError(null);
    setCreatedDrafts(null);
    setPreparingImage(true);
    clearImageSelection();

    try {
      const resized = await resizeImageToJpeg(file);
      if (resized.size > MAX_MEDIA_BYTES) {
        setSubmitError('Image exceeds the 4 MB limit.');
        return;
      }
      const url = URL.createObjectURL(resized);
      setImageFile(resized);
      setImagePreviewUrl(url);
    } catch (err) {
      setSubmitError(
        err instanceof Error ? err.message : 'Failed to prepare image.',
      );
    } finally {
      setPreparingImage(false);
    }
  }

  async function handleProcess(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSubmitError(null);
    setCreatedDrafts(null);

    setSubmitting(true);
    try {
      let result: { drafts: InboxMessageDraftChip[] };

      if (composeTab === 'text') {
        const trimmedText = text.trim();
        if (!trimmedText) {
          setSubmitError('Please enter a message before processing.');
          return;
        }
        const payload = {
          channel,
          text: trimmedText,
          ...(sender.trim() ? { sender: sender.trim() } : {}),
        };
        result = await apiFetch<{ drafts: InboxMessageDraftChip[] }>(
          '/inbox/messages',
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(payload),
          },
        );
        setText('');
        setSender('');
      } else if (composeTab === 'voice') {
        if (!voiceFile) {
          setSubmitError('Record or select an audio file first.');
          return;
        }
        if (voiceFile.size > MAX_MEDIA_BYTES) {
          setSubmitError('File exceeds the 4 MB limit.');
          return;
        }
        const form = new FormData();
        form.append('file', voiceFile);
        if (sender.trim()) form.append('sender', sender.trim());
        if (voiceCaption.trim()) form.append('caption', voiceCaption.trim());

        result = await apiFetch<{ drafts: InboxMessageDraftChip[] }>(
          '/inbox/media',
          {
            method: 'POST',
            body: form,
          },
        );
        clearVoiceSelection();
        setVoiceCaption('');
        setSender('');
      } else {
        if (!imageFile) {
          setSubmitError('Select an image file first.');
          return;
        }
        if (imageFile.size > MAX_MEDIA_BYTES) {
          setSubmitError('File exceeds the 4 MB limit.');
          return;
        }
        const form = new FormData();
        form.append('file', imageFile);
        if (sender.trim()) form.append('sender', sender.trim());
        if (imageCaption.trim()) form.append('caption', imageCaption.trim());

        result = await apiFetch<{ drafts: InboxMessageDraftChip[] }>(
          '/inbox/media',
          {
            method: 'POST',
            body: form,
          },
        );
        clearImageSelection();
        setImageCaption('');
        setSender('');
      }

      setCreatedDrafts(result.drafts);
      notifyDraftsUpdated();
      await fetchMessages();
    } catch (err) {
      if (err instanceof UnauthorizedError) {
        router.replace('/login');
        router.refresh();
        return;
      }
      setSubmitError(
        err instanceof ApiRequestError
          ? `${err.status}: ${err.message}`
          : err instanceof Error
            ? err.message
            : 'Failed to process message.',
      );
      await fetchMessages();
    } finally {
      setSubmitting(false);
    }
  }

  async function handleRetryMessage(messageId: number) {
    setRetryingMessageId(messageId);
    setRetryErrors((prev) => {
      const next = { ...prev };
      delete next[messageId];
      return next;
    });

    try {
      await apiFetch(`/inbox/messages/${messageId}/retry`, {
        method: 'POST',
      });
      notifyDraftsUpdated();
      await fetchMessages();
    } catch (err) {
      if (err instanceof UnauthorizedError) {
        router.replace('/login');
        router.refresh();
        return;
      }
      const message =
        err instanceof ApiRequestError
          ? `${err.status}: ${err.message}`
          : err instanceof Error
            ? err.message
            : 'Retry failed.';
      setRetryErrors((prev) => ({ ...prev, [messageId]: message }));
      await fetchMessages();
    } finally {
      setRetryingMessageId(null);
    }
  }

  const filteredMessages = useMemo(() => {
    return messages
      .map((msg) => {
        const matchingDrafts = msg.drafts.filter((d) => {
          const statusMatch =
            statusFilter === 'all' || d.status === statusFilter;
          const deptMatch =
            user.role !== 'admin' ||
            departmentFilter === 'all' ||
            d.department === departmentFilter;
          return statusMatch && deptMatch;
        });
        return { ...msg, matchingDrafts };
      })
      .filter((msg) => {
        if (statusFilter === 'all' && departmentFilter === 'all') {
          return true;
        }
        return msg.matchingDrafts.length > 0;
      });
  }, [messages, statusFilter, departmentFilter, user.role]);

  const disableProcess =
    submitting || recording || preparingVoice || preparingImage;

  return (
    <div className="mx-auto max-w-5xl space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold text-slate-900">Inbox</h1>
          <p className="text-sm text-slate-600">
            Ingest incoming messages and review generated department drafts.
          </p>
        </div>
      </div>

      {/* New message card */}
      <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-base font-semibold text-slate-900">New message</h2>

          <div
            role="tablist"
            aria-label="Message input type"
            className="inline-flex rounded-lg border border-slate-200 bg-slate-100 p-0.5"
          >
            {(['text', 'voice', 'image'] as const).map((tab) => {
              const active = composeTab === tab;
              const label =
                tab === 'text' ? 'Text' : tab === 'voice' ? 'Voice' : 'Image';
              return (
                <button
                  key={tab}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  disabled={submitting || recording}
                  onClick={() => {
                    setComposeTab(tab);
                    setSubmitError(null);
                    setCreatedDrafts(null);
                  }}
                  className={`rounded-md px-3 py-1.5 text-xs font-medium transition ${
                    active
                      ? 'bg-[#0B1F4B] text-white shadow-xs'
                      : 'text-slate-700 hover:text-slate-900'
                  }`}
                >
                  {label}
                </button>
              );
            })}
          </div>
        </div>

        <form onSubmit={handleProcess} className="mt-4 space-y-4">
          {composeTab === 'text' && (
            <>
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <label
                    htmlFor="channel"
                    className="block text-sm font-medium text-slate-700"
                  >
                    Channel
                  </label>
                  <select
                    id="channel"
                    value={channel}
                    disabled={submitting}
                    onChange={(e) =>
                      setChannel(e.target.value as 'whatsapp' | 'sms' | 'email')
                    }
                    className="mt-1 block w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-[#0B1F4B] focus:outline-none disabled:bg-slate-50"
                  >
                    <option value="whatsapp">WhatsApp</option>
                    <option value="sms">SMS</option>
                    <option value="email">Email</option>
                  </select>
                </div>

                <div>
                  <label
                    htmlFor="sender"
                    className="block text-sm font-medium text-slate-700"
                  >
                    Sender{' '}
                    <span className="font-normal text-slate-400">(optional)</span>
                  </label>
                  <input
                    id="sender"
                    type="text"
                    value={sender}
                    disabled={submitting}
                    onChange={(e) => setSender(e.target.value)}
                    placeholder="e.g. +92-300-5550133 or dealer name"
                    className="mt-1 block w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 placeholder-slate-400 focus:border-[#0B1F4B] focus:outline-none disabled:bg-slate-50"
                  />
                </div>
              </div>

              <div>
                <label
                  htmlFor="message-text"
                  className="block text-sm font-medium text-slate-700"
                >
                  Message
                </label>
                <textarea
                  id="message-text"
                  rows={4}
                  value={text}
                  disabled={submitting}
                  onChange={(e) => setText(e.target.value)}
                  placeholder="Paste WhatsApp, SMS, or email text in English or Roman Urdu..."
                  className="mt-1 block w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 placeholder-slate-400 focus:border-[#0B1F4B] focus:outline-none disabled:bg-slate-50"
                />
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <span className="text-xs font-medium text-slate-500">
                  Fill sample:
                </span>
                {SAMPLE_MESSAGES.map((sample) => (
                  <button
                    key={sample.label}
                    type="button"
                    disabled={submitting}
                    onClick={() => {
                      setChannel(sample.channel);
                      setSender(sample.sender);
                      setText(sample.text);
                      setSubmitError(null);
                      setCreatedDrafts(null);
                    }}
                    className="rounded-md border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs font-medium text-slate-700 transition hover:bg-slate-100 disabled:opacity-50"
                  >
                    {sample.label}
                  </button>
                ))}
              </div>
            </>
          )}

          {composeTab === 'voice' && (
            <div className="space-y-4">
              <div>
                <label
                  htmlFor="voice-sender"
                  className="block text-sm font-medium text-slate-700"
                >
                  Sender{' '}
                  <span className="font-normal text-slate-400">(optional)</span>
                </label>
                <input
                  id="voice-sender"
                  type="text"
                  value={sender}
                  disabled={submitting}
                  onChange={(e) => setSender(e.target.value)}
                  placeholder="e.g. +92-300-5550133"
                  className="mt-1 block w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 placeholder-slate-400 focus:border-[#0B1F4B] focus:outline-none disabled:bg-slate-50"
                />
              </div>

              <div className="rounded-lg border border-slate-200 bg-slate-50 p-4 space-y-3">
                <div className="flex flex-wrap items-center gap-3">
                  {!recording ? (
                    <button
                      type="button"
                      disabled={submitting || preparingVoice}
                      onClick={() => void startRecording()}
                      className="inline-flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-medium text-slate-800 hover:bg-slate-100 disabled:opacity-50"
                    >
                      <span className="h-2.5 w-2.5 rounded-full bg-red-600" />
                      Record voice note
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={stopRecording}
                      className="inline-flex items-center gap-2 rounded-lg bg-red-600 px-3 py-2 text-sm font-medium text-white hover:bg-red-700"
                    >
                      <span className="h-2.5 w-2.5 rounded-sm bg-white" />
                      Stop ({formatSecondsClock(recordSeconds)} / 01:30)
                    </button>
                  )}

                  <label className="inline-flex cursor-pointer items-center gap-2 rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-100">
                    <span>Choose audio file</span>
                    <input
                      ref={voiceFileInputRef}
                      type="file"
                      accept="audio/wav,audio/mpeg,audio/ogg,audio/aac,audio/flac,.wav,.mp3,.ogg,.aac,.flac"
                      disabled={submitting || recording || preparingVoice}
                      onChange={(e) => void handleVoiceFileChange(e)}
                      className="sr-only"
                    />
                  </label>

                  {preparingVoice && (
                    <span className="inline-flex items-center gap-1.5 text-xs text-slate-600">
                      <Spinner className="h-3.5 w-3.5" />
                      Converting to 16 kHz mono WAV...
                    </span>
                  )}
                </div>

                {voiceFile && voicePreviewUrl && (
                  <div className="space-y-2 rounded-lg border border-slate-200 bg-white p-3">
                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600">
                      <span>
                        Ready: <strong>{voiceFile.name}</strong> (
                        {(voiceFile.size / 1024).toFixed(0)} KB, 16 kHz mono WAV)
                      </span>
                      <button
                        type="button"
                        disabled={submitting}
                        onClick={clearVoiceSelection}
                        className="text-red-700 hover:underline"
                      >
                        Remove
                      </button>
                    </div>
                    <audio
                      controls
                      src={voicePreviewUrl}
                      className="w-full"
                    />
                  </div>
                )}

                <p className="text-xs text-slate-500">
                  Max 90 seconds recording, max 4 MB. Re-encoded to 16 kHz mono
                  WAV in the browser before upload.
                </p>
              </div>

              <div>
                <label
                  htmlFor="voice-caption"
                  className="block text-sm font-medium text-slate-700"
                >
                  Note / caption{' '}
                  <span className="font-normal text-slate-400">(optional)</span>
                </label>
                <input
                  id="voice-caption"
                  type="text"
                  value={voiceCaption}
                  disabled={submitting}
                  onChange={(e) => setVoiceCaption(e.target.value)}
                  placeholder="Optional context for the voice note"
                  className="mt-1 block w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 placeholder-slate-400 focus:border-[#0B1F4B] focus:outline-none disabled:bg-slate-50"
                />
              </div>
            </div>
          )}

          {composeTab === 'image' && (
            <div className="space-y-4">
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <label
                    htmlFor="image-sender"
                    className="block text-sm font-medium text-slate-700"
                  >
                    Sender{' '}
                    <span className="font-normal text-slate-400">(optional)</span>
                  </label>
                  <input
                    id="image-sender"
                    type="text"
                    value={sender}
                    disabled={submitting}
                    onChange={(e) => setSender(e.target.value)}
                    placeholder="e.g. +92-300-5550133"
                    className="mt-1 block w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 placeholder-slate-400 focus:border-[#0B1F4B] focus:outline-none disabled:bg-slate-50"
                  />
                </div>

                <div>
                  <label
                    htmlFor="image-caption"
                    className="block text-sm font-medium text-slate-700"
                  >
                    Caption{' '}
                    <span className="font-normal text-slate-400">(optional)</span>
                  </label>
                  <input
                    id="image-caption"
                    type="text"
                    value={imageCaption}
                    disabled={submitting}
                    onChange={(e) => setImageCaption(e.target.value)}
                    placeholder="e.g. Deposit slip for Plot A-133"
                    className="mt-1 block w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 placeholder-slate-400 focus:border-[#0B1F4B] focus:outline-none disabled:bg-slate-50"
                  />
                </div>
              </div>

              <div className="rounded-lg border border-slate-200 bg-slate-50 p-4 space-y-3">
                <div className="flex flex-wrap items-center gap-3">
                  <label className="inline-flex cursor-pointer items-center gap-2 rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-100">
                    <span>Choose deposit slip / screenshot</span>
                    <input
                      ref={imageFileInputRef}
                      type="file"
                      accept="image/jpeg,image/png,image/webp,.jpg,.jpeg,.png,.webp"
                      disabled={submitting || preparingImage}
                      onChange={(e) => void handleImageFileChange(e)}
                      className="sr-only"
                    />
                  </label>

                  {preparingImage && (
                    <span className="inline-flex items-center gap-1.5 text-xs text-slate-600">
                      <Spinner className="h-3.5 w-3.5" />
                      Resizing image...
                    </span>
                  )}
                </div>

                {imageFile && imagePreviewUrl && (
                  <div className="space-y-2 rounded-lg border border-slate-200 bg-white p-3">
                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600">
                      <span>
                        Ready: <strong>{imageFile.name}</strong> (
                        {(imageFile.size / 1024).toFixed(0)} KB, JPEG)
                      </span>
                      <button
                        type="button"
                        disabled={submitting}
                        onClick={clearImageSelection}
                        className="text-red-700 hover:underline"
                      >
                        Remove
                      </button>
                    </div>
                    <img
                      src={imagePreviewUrl}
                      alt="Selected upload preview"
                      className="max-h-64 rounded-lg border border-slate-200 object-contain"
                    />
                  </div>
                )}

                <p className="text-xs text-slate-500">
                  Allowed: JPEG, PNG, WebP. Resized in the browser to max 1600
                  px (JPEG 0.8), max 4 MB.
                </p>
              </div>
            </div>
          )}

          {submitError && (
            <div
              role="alert"
              className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700"
            >
              {submitError}
            </div>
          )}

          {createdDrafts !== null && (
            <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2.5 text-sm text-emerald-900">
              {createdDrafts.length === 0 ? (
                <p>No action needed — no drafts were created.</p>
              ) : (
                <ul className="space-y-1.5">
                  {createdDrafts.map((draft) => {
                    const deptLabel = DEPARTMENT_LABELS[draft.department];
                    const canOpen =
                      user.role === 'admin' ||
                      user.department === draft.department;

                    return (
                      <li
                        key={draft.id}
                        className="flex flex-wrap items-center justify-between gap-2"
                      >
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-medium">{deptLabel}</span>
                          <StatusBadge status={draft.status} />
                        </div>
                        {canOpen ? (
                          <Link
                            href={`/review/${draft.id}`}
                            className="text-xs font-semibold text-[#0B1F4B] underline hover:text-[#09193D]"
                          >
                            Review draft #{draft.id} →
                          </Link>
                        ) : (
                          <span className="text-xs text-slate-600">
                            Sent to {deptLabel}. You can&apos;t open it from
                            this account.
                          </span>
                        )}
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>
          )}

          <div className="flex justify-end">
            <button
              type="submit"
              disabled={disableProcess}
              className="inline-flex items-center gap-2 rounded-lg bg-[#0B1F4B] px-4 py-2 text-sm font-medium text-white transition hover:bg-[#09193D] disabled:cursor-not-allowed disabled:opacity-60"
            >
              {submitting && <Spinner />}
              {submitting ? 'Processing...' : 'Process'}
            </button>
          </div>
        </form>
      </section>

      {/* Messages and drafts list */}
      <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-base font-semibold text-slate-900">Messages</h2>
          <div className="flex flex-wrap items-center gap-2">
            {user.role === 'admin' && (
              <select
                aria-label="Filter by department"
                value={departmentFilter}
                onChange={(e) =>
                  setDepartmentFilter(e.target.value as 'all' | Department)
                }
                className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm text-slate-700 focus:border-[#0B1F4B] focus:outline-none"
              >
                <option value="all">All departments</option>
                {DEPARTMENTS.map((dept) => (
                  <option key={dept} value={dept}>
                    {DEPARTMENT_LABELS[dept]}
                  </option>
                ))}
              </select>
            )}
            <button
              type="button"
              onClick={() => void fetchMessages()}
              disabled={loading}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm font-medium text-slate-700 transition hover:bg-slate-50 disabled:opacity-60"
            >
              {loading && <Spinner className="h-3.5 w-3.5" />}
              Refresh
            </button>
          </div>
        </div>

        {/* Filter tabs */}
        <div className="mt-4 flex flex-wrap gap-2 border-b border-slate-200 pb-3">
          {STATUS_TABS.map((tab) => {
            const active = statusFilter === tab.value;
            return (
              <button
                key={tab.value}
                type="button"
                onClick={() => setStatusFilter(tab.value)}
                className={`rounded-lg px-3 py-1.5 text-xs font-medium transition ${
                  active
                    ? 'bg-[#0B1F4B] text-white'
                    : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                }`}
              >
                {tab.label}
              </button>
            );
          })}
        </div>

        <div className="mt-4">
          {loading && (
            <div className="flex items-center gap-2 py-8 text-sm text-slate-500">
              <Spinner />
              Loading messages...
            </div>
          )}

          {!loading && loadError && (
            <div
              role="alert"
              className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700"
            >
              {loadError}
            </div>
          )}

          {!loading && !loadError && filteredMessages.length === 0 && (
            <div className="rounded-lg border border-slate-200 bg-slate-50 px-4 py-8 text-center text-sm text-slate-500">
              No messages match the selected filters.
            </div>
          )}

          {!loading && !loadError && filteredMessages.length > 0 && (
            <ul className="divide-y divide-slate-200">
              {filteredMessages.map((msg) => {
                const isFailed =
                  msg.status === 'processing_failed' || msg.status === 'failed';
                const isRetrying = retryingMessageId === msg.id;
                const retryError = retryErrors[msg.id];

                return (
                  <li key={msg.id} className="py-4 first:pt-0 last:pb-0">
                    <div className="flex items-start gap-3">
                      <ChannelIcon channel={msg.channel} />
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="text-xs font-medium uppercase tracking-wide text-slate-500">
                            {msg.channel}
                          </span>
                          <span className="text-xs text-slate-500">
                            {formatDateTime(msg.received_at)}
                          </span>
                        </div>

                        <p className="mt-1 text-sm text-slate-900">
                          {msg.short_text || '(No text)'}
                        </p>

                        {isFailed && (
                          <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-800">
                            <span>
                              Processing failed:{' '}
                              {retryError || msg.error || 'Unknown error'}
                            </span>
                            <button
                              type="button"
                              disabled={isRetrying}
                              onClick={() => void handleRetryMessage(msg.id)}
                              className="inline-flex items-center gap-1.5 rounded-md bg-red-700 px-2.5 py-1 font-medium text-white hover:bg-red-800 disabled:opacity-60"
                            >
                              {isRetrying && <Spinner className="h-3 w-3" />}
                              {isRetrying ? 'Retrying...' : 'Retry'}
                            </button>
                          </div>
                        )}

                        <div className="mt-2.5 flex flex-wrap gap-2">
                          {msg.matchingDrafts.length === 0 ? (
                            !isFailed && (
                              <span className="inline-flex items-center rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-medium text-slate-600">
                                {msg.status === 'no_action'
                                  ? 'No action needed'
                                  : 'No drafts generated'}
                              </span>
                            )
                          ) : (
                            msg.matchingDrafts.map((chip) => (
                              <Link
                                key={chip.id}
                                href={`/review/${chip.id}`}
                                className="inline-flex items-center gap-2 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs font-medium text-slate-800 transition hover:border-[#0B1F4B] hover:bg-slate-100"
                              >
                                <span>{DEPARTMENT_LABELS[chip.department]}</span>
                                <StatusBadge status={chip.status} />
                              </Link>
                            ))
                          )}
                        </div>
                      </div>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      </section>
    </div>
  );
}
