import { useInjection } from '@jsfsi-core/ts-react';
import { LoaderCircle, Mic, Square } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import { z } from 'zod';
import { OfficeStore } from '../../../domain/services/office-store/OfficeStore';

import { readFile } from '../attachments/useAttachments';
import { Button } from '../primitives/button';
import { type Recording, startRecording } from './Recorder';

/** The longest recording, in milliseconds: the office transcribes up to two minutes at once. */
const MAX_RECORDING_MS = 120_000;

const heard = z.object({ text: z.string() });

type MicButtonProps = {
  /** The words heard, to put in the text where the cursor is. */
  readonly onText: (text: string) => void;
  readonly disabled?: boolean;
};

/**
 * Speak instead of typing: press to record, press again to stop. The office transcribes on this computer, so nothing
 * recorded leaves it; the first time, it fetches its speech model.
 */
export function MicButton({ onText, disabled = false }: MicButtonProps) {
  const { t } = useTranslation();
  const { run } = useInjection(OfficeStore);
  const [state, setState] = useState<'idle' | 'recording' | 'hearing'>('idle');
  const recording = useRef<Recording | undefined>(undefined);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  useEffect(
    () => () => {
      clearTimeout(timer.current);
      recording.current?.cancel();
    },
    [],
  );

  const stop = async () => {
    const current = recording.current!;
    recording.current = undefined;
    clearTimeout(timer.current);
    setState('hearing');
    const [wav] = await current.stop();
    const audio = wav
      ? await readFile(new File([wav], 'speech.wav', { type: 'audio/wav' }))
      : undefined;
    if (!audio) {
      toast.error(t('speech.unreadable'));
      setState('idle');
      return;
    }
    const [value] = await run('speech.transcribe', { audio: audio.data });
    setState('idle');
    const words = heard.safeParse(value);
    if (words.success && words.data.text) onText(words.data.text);
  };

  const start = async () => {
    setState('recording');
    const [started, failure] = await startRecording();
    if (failure) {
      toast.error(t('speech.noMicrophone'));
      setState('idle');
      return;
    }
    recording.current = started;
    timer.current = setTimeout(() => void stop(), MAX_RECORDING_MS);
    // Warms the model while the user speaks; the first time, this fetches it.
    void run('speech.prepare', {});
  };

  const label = t(
    state === 'recording' ? 'speech.stop' : state === 'hearing' ? 'speech.hearing' : 'speech.start',
  );
  return (
    <Button
      type="button"
      size="icon"
      variant={state === 'recording' ? 'destructive' : 'outline'}
      aria-label={label}
      aria-pressed={state === 'recording'}
      title={`${label}. ${t('speech.hint')}`}
      disabled={disabled || state === 'hearing'}
      onClick={() => void (state === 'recording' ? stop() : start())}
    >
      {state === 'recording' ? (
        <Square />
      ) : state === 'hearing' ? (
        <LoaderCircle className="animate-spin" />
      ) : (
        <Mic />
      )}
    </Button>
  );
}
