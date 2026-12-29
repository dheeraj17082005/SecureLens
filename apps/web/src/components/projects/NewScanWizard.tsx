'use client';

import { useRef, useState, type DragEvent } from 'react';
import { useRouter } from 'next/navigation';
import { ArrowLeft, ArrowRight, Check, FileArchive, Play, Trash2, UploadCloud } from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { Panel } from '@/components/ui/Panel';
import { ErrorState } from '@/components/ui/States';
import { useToast } from '@/components/ui/Toast';
import {
  MAX_RECOMMENDED_UPLOAD_BYTES,
  createProject,
  uploadProjectScan,
} from '@/lib/api/securelens';
import { cn, formatBytes } from '@/lib/utils';

type Step = 1 | 2 | 3;

export function NewScanWizard() {
  const router = useRouter();
  const { notify } = useToast();
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [step, setStep] = useState<Step>(1);
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [existingProjectId, setExistingProjectId] = useState('');
  const [useExistingId, setUseExistingId] = useState(false);

  const [file, setFile] = useState<File | null>(null);
  const [dragActive, setDragActive] = useState(false);
  const [fileError, setFileError] = useState<string | null>(null);

  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<unknown>(null);

  const validateAndSelectFile = (candidate: File | null) => {
    setFileError(null);
    if (!candidate) return;

    if (!candidate.name.toLowerCase().endsWith('.zip')) {
      setFileError('Only .zip archives are accepted. Select a zipped Node.js project.');
      return;
    }

    if (candidate.size > MAX_RECOMMENDED_UPLOAD_BYTES) {
      setFileError(
        `Archive exceeds the ${formatBytes(MAX_RECOMMENDED_UPLOAD_BYTES)} upload limit.`,
      );
      return;
    }

    setFile(candidate);
  };

  const handleDrop = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    setDragActive(false);
    validateAndSelectFile(event.dataTransfer.files?.[0] ?? null);
  };

  const canProceedStep1 = useExistingId
    ? /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
        existingProjectId.trim(),
      )
    : name.trim().length >= 2;

  const handleSubmit = async () => {
    if (!file || submitting) return;
    setSubmitting(true);
    setSubmitError(null);

    try {
      let projectId = existingProjectId.trim();

      if (!useExistingId) {
        const created = await createProject({
          name: name.trim(),
          ...(description.trim() ? { description: description.trim() } : {}),
        });
        projectId = created.id;
      }

      const accepted = await uploadProjectScan(projectId, file);
      notify(
        'success',
        'Scan queued',
        `Scan ${accepted.scanId.slice(0, 8)} is now ${accepted.status}.`,
      );
      router.push(`/scans/${accepted.scanId}`);
    } catch (err) {
      setSubmitError(err);
      notify(
        'error',
        'Could not start scan',
        err instanceof Error ? err.message : 'Request failed.',
      );
    } finally {
      setSubmitting(false);
    }
  };

  const steps: Array<{ number: Step; title: string; caption: string }> = [
    { number: 1, title: 'Project details', caption: 'Name or existing UUID' },
    { number: 2, title: 'Upload archive', caption: 'Node.js .zip file' },
    { number: 3, title: 'Start scan', caption: 'Confirm and queue' },
  ];

  return (
    <div className="mx-auto max-w-3xl space-y-7">
      <div>
        <h1 className="text-[30px] font-semibold leading-[1.15] tracking-[-0.025em] text-[#F8FAFC]">
          New security scan
        </h1>
        <p className="mt-1.5 text-[15px] text-[#A8B6C9]">
          Upload a zipped Node.js codebase for isolated Semgrep static analysis.
        </p>
      </div>

      {/* Stepper */}
      <ol className="grid gap-3 sm:grid-cols-3" aria-label="Scan setup steps">
        {steps.map((item) => {
          const isCurrent = step === item.number;
          const isDone = step > item.number;
          return (
            <li
              key={item.number}
              className={cn(
                'flex items-center gap-3.5 rounded-lg border px-4 py-3 transition-colors',
                isCurrent
                  ? 'border-[#A3E635]/50 bg-[#172438]'
                  : isDone
                    ? 'border-[#4ADE80]/30 bg-[#111D2E]'
                    : 'border-slate-400/14 bg-[#0D1625]',
              )}
            >
              <span
                className={cn(
                  'flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-[13px] font-semibold',
                  isDone
                    ? 'bg-[#4ADE80] text-[#0B1220]'
                    : isCurrent
                      ? 'bg-[#A3E635] text-[#0B1220]'
                      : 'border border-slate-500/40 text-[#74849A]',
                )}
              >
                {isDone ? <Check className="h-4 w-4" aria-hidden="true" /> : item.number}
              </span>
              <div className="min-w-0">
                <p className="truncate text-[14px] font-semibold text-[#F8FAFC]">{item.title}</p>
                <p className="truncate text-[12px] text-[#74849A]">{item.caption}</p>
              </div>
            </li>
          );
        })}
      </ol>

      <Panel className="p-6 sm:p-8">
        {step === 1 ? (
          <div className="space-y-6">
            <div className="inline-flex w-full rounded-md border border-slate-400/14 bg-[#0D1625] p-1">
              <button
                type="button"
                onClick={() => setUseExistingId(false)}
                className={cn(
                  'flex-1 rounded px-4 py-2 text-[14px] font-medium transition-colors cursor-pointer',
                  !useExistingId
                    ? 'bg-[#172438] text-[#F8FAFC]'
                    : 'text-[#A8B6C9] hover:text-[#F8FAFC]',
                )}
              >
                Create new project
              </button>
              <button
                type="button"
                onClick={() => setUseExistingId(true)}
                className={cn(
                  'flex-1 rounded px-4 py-2 text-[14px] font-medium transition-colors cursor-pointer',
                  useExistingId
                    ? 'bg-[#172438] text-[#F8FAFC]'
                    : 'text-[#A8B6C9] hover:text-[#F8FAFC]',
                )}
              >
                Use existing project ID
              </button>
            </div>

            {!useExistingId ? (
              <div className="space-y-5">
                <div>
                  <label
                    htmlFor="project-name"
                    className="mb-2 block text-[14px] font-medium text-[#F8FAFC]"
                  >
                    Project name <span className="text-[#F87171]">*</span>
                  </label>
                  <input
                    id="project-name"
                    type="text"
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    maxLength={160}
                    placeholder="e.g. payments-api-service"
                    className="h-11 w-full rounded-md border border-slate-400/20 bg-[#0B1220] px-3.5 text-[14px] text-[#F8FAFC] placeholder:text-[#74849A] focus:border-[#A3E635]/70 focus:outline-none"
                  />
                </div>
                <div>
                  <label
                    htmlFor="project-description"
                    className="mb-2 block text-[14px] font-medium text-[#F8FAFC]"
                  >
                    Description <span className="font-normal text-[#74849A]">(optional)</span>
                  </label>
                  <textarea
                    id="project-description"
                    rows={3}
                    value={description}
                    onChange={(e) => setDescription(e.target.value)}
                    placeholder="Express REST API handling billing and authentication..."
                    className="w-full rounded-md border border-slate-400/20 bg-[#0B1220] px-3.5 py-2.5 text-[14px] text-[#F8FAFC] placeholder:text-[#74849A] focus:border-[#A3E635]/70 focus:outline-none"
                  />
                </div>
              </div>
            ) : (
              <div>
                <label
                  htmlFor="existing-project-id"
                  className="mb-2 block text-[14px] font-medium text-[#F8FAFC]"
                >
                  Existing Project UUID <span className="text-[#F87171]">*</span>
                </label>
                <input
                  id="existing-project-id"
                  type="text"
                  value={existingProjectId}
                  onChange={(e) => setExistingProjectId(e.target.value)}
                  placeholder="4f522797-7de0-4e80-85cd-642de190ff81"
                  className="h-11 w-full rounded-md border border-slate-400/20 bg-[#0B1220] px-3.5 font-mono text-[14px] text-[#F8FAFC] placeholder:text-[#74849A] focus:border-[#A3E635]/70 focus:outline-none"
                />
                <p className="mt-2 text-[13px] text-[#74849A]">
                  Uploads the archive directly to this project via{' '}
                  <code className="font-mono text-[#A8B6C9]">POST /api/projects/:id/scans</code>.
                </p>
              </div>
            )}

            <div className="flex justify-end border-t border-slate-400/14 pt-5">
              <Button
                variant="primary"
                size="lg"
                disabled={!canProceedStep1}
                onClick={() => setStep(2)}
                icon={<ArrowRight className="h-4 w-4" aria-hidden="true" />}
              >
                Continue to upload
              </Button>
            </div>
          </div>
        ) : null}

        {step === 2 ? (
          <div className="space-y-6">
            <div
              onDragOver={(e) => {
                e.preventDefault();
                setDragActive(true);
              }}
              onDragLeave={() => setDragActive(false)}
              onDrop={handleDrop}
              className={cn(
                'flex flex-col items-center justify-center rounded-lg border-2 border-dashed px-6 py-14 text-center transition-colors',
                dragActive
                  ? 'border-[#A3E635] bg-[#172438]'
                  : 'border-slate-400/25 bg-[#0B1220] hover:border-slate-400/40',
              )}
            >
              <div className="mb-4 flex h-14 w-14 items-center justify-center rounded-xl border border-slate-400/20 bg-[#172438] text-[#A3E635]">
                <UploadCloud className="h-7 w-7" aria-hidden="true" />
              </div>
              <p className="text-[16px] font-semibold text-[#F8FAFC]">
                Drag and drop your project ZIP archive
              </p>
              <p className="mt-2 max-w-md text-[14px] leading-relaxed text-[#A8B6C9]">
                Accepts <code className="font-mono text-[#F8FAFC]">.zip</code> files up to{' '}
                {formatBytes(MAX_RECOMMENDED_UPLOAD_BYTES)}. Archives are validated server-side for
                traversal, symlinks, encrypted entries, and ZIP bombs.
              </p>
              <input
                ref={fileInputRef}
                type="file"
                accept=".zip,application/zip"
                onChange={(e) => validateAndSelectFile(e.target.files?.[0] ?? null)}
                className="sr-only"
                aria-label="Choose ZIP file"
              />
              <Button
                variant="secondary"
                size="md"
                className="mt-6"
                onClick={() => fileInputRef.current?.click()}
              >
                Browse files
              </Button>
            </div>

            {fileError ? (
              <p
                role="alert"
                className="rounded-md border border-[#F87171]/35 bg-[#F87171]/12 px-4 py-3 text-[14px] text-[#FCA5A5]"
              >
                {fileError}
              </p>
            ) : null}

            {file ? (
              <div className="flex items-center justify-between gap-4 rounded-md border border-slate-400/20 bg-[#172438] px-4 py-3.5">
                <div className="flex min-w-0 items-center gap-3.5">
                  <FileArchive className="h-6 w-6 shrink-0 text-[#A3E635]" aria-hidden="true" />
                  <div className="min-w-0">
                    <p className="truncate font-mono text-[14px] font-medium text-[#F8FAFC]">
                      {file.name}
                    </p>
                    <p className="text-[13px] text-[#A8B6C9] tabular-nums">
                      {formatBytes(file.size)}
                    </p>
                  </div>
                </div>
                <Button
                  variant="ghost"
                  size="sm"
                  aria-label="Remove selected file"
                  onClick={() => {
                    setFile(null);
                    setFileError(null);
                    if (fileInputRef.current) fileInputRef.current.value = '';
                  }}
                  icon={<Trash2 className="h-4 w-4" aria-hidden="true" />}
                >
                  Remove
                </Button>
              </div>
            ) : null}

            <div className="flex items-center justify-between border-t border-slate-400/14 pt-5">
              <Button
                variant="ghost"
                size="md"
                onClick={() => setStep(1)}
                icon={<ArrowLeft className="h-4 w-4" aria-hidden="true" />}
              >
                Back
              </Button>
              <Button
                variant="primary"
                size="lg"
                disabled={!file}
                onClick={() => setStep(3)}
                icon={<ArrowRight className="h-4 w-4" aria-hidden="true" />}
              >
                Review scan
              </Button>
            </div>
          </div>
        ) : null}

        {step === 3 ? (
          <div className="space-y-6">
            <dl className="divide-y divide-slate-400/14 rounded-lg border border-slate-400/14 bg-[#0B1220] px-5 text-[14px]">
              <div className="flex flex-wrap items-center justify-between gap-2 py-4">
                <dt className="text-[#A8B6C9]">
                  {useExistingId ? 'Target project ID' : 'Project name'}
                </dt>
                <dd className="break-all font-medium text-[#F8FAFC]">
                  {useExistingId ? (
                    <span className="font-mono text-[13px]">{existingProjectId.trim()}</span>
                  ) : (
                    name.trim()
                  )}
                </dd>
              </div>
              {!useExistingId && description.trim() ? (
                <div className="flex flex-wrap items-start justify-between gap-2 py-4">
                  <dt className="text-[#A8B6C9]">Description</dt>
                  <dd className="max-w-md text-right text-[#F8FAFC]">{description.trim()}</dd>
                </div>
              ) : null}
              <div className="flex flex-wrap items-center justify-between gap-2 py-4">
                <dt className="text-[#A8B6C9]">Source archive</dt>
                <dd className="font-mono text-[13px] text-[#F8FAFC]">
                  {file?.name} ({file ? formatBytes(file.size) : '0 B'})
                </dd>
              </div>
              <div className="flex flex-wrap items-center justify-between gap-2 py-4">
                <dt className="text-[#A8B6C9]">Scanner engine</dt>
                <dd className="text-[#F8FAFC]">Semgrep static analysis (asynchronous queue)</dd>
              </div>
            </dl>

            {submitError ? <ErrorState error={submitError} title="Scan submission failed" /> : null}

            <div className="flex items-center justify-between border-t border-slate-400/14 pt-5">
              <Button
                variant="ghost"
                size="md"
                disabled={submitting}
                onClick={() => setStep(2)}
                icon={<ArrowLeft className="h-4 w-4" aria-hidden="true" />}
              >
                Back
              </Button>
              <Button
                variant="primary"
                size="lg"
                loading={submitting}
                onClick={() => void handleSubmit()}
                icon={<Play className="h-4 w-4" aria-hidden="true" />}
              >
                {submitting ? 'Submitting scan...' : 'Start security scan'}
              </Button>
            </div>
          </div>
        ) : null}
      </Panel>
    </div>
  );
}
