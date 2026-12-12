import { AudioLines, Play, Square, RefreshCw } from 'lucide-react';
import { useEffect, useId, useRef, useState } from 'react';
import { useScopedOperation } from '../../api/use-scoped-operation';
import { formatMessage, useMessages } from '../../localization/messages';
import { ClarityBadge } from '../components/ClarityBadge';
import { ClarityButton } from '../components/ClarityButton';
import {
  audioInventory,
  matchesReceipt,
  position,
  type AudioInventory,
  type AudioReceipt,
} from './case-audio';
import { caseAudioMessages } from './case-audio.copy';
import type { AgentReviewTransport } from './use-agent-review-transport';
import './case-audio.css';

type Panel =
  | { inventory: AudioInventory }
  | { error: 'unavailable' | 'loadingFailed' | 'playFailed' };
type Active = { clipId: string; playing: boolean };

/** A read-only Case register, never a document approval or a media attachment for an agent. */
export function ClarityCaseAudio({
  caseId,
  transport,
}: Readonly<{ caseId: string; transport: AgentReviewTransport }>) {
  const t = useMessages(caseAudioMessages);
  const title = useId();
  const path =
    '/audit-assistance/cases/' + encodeURIComponent(caseId) + '/audio';
  const scope = transport.scope + path;
  const reads = useScopedOperation(scope + ':inventory');
  const media = useScopedOperation(scope + ':media');
  const [panel, setPanel] = useState<Panel | null>(null);
  const [active, setActive] = useState<Active | null>(null);
  const audio = useRef<HTMLAudioElement>(null);
  async function load() {
    const signal = reads.begin();
    if (!signal) return;
    try {
      const result = await transport.read(signal, path);
      if (signal.aborted) return;
      if (
        result.status === 'notFound' ||
        result.status === 'forbidden' ||
        result.status === 'unauthorized'
      ) {
        setPanel(null);
        return;
      }
      if (result.status !== 'ok') {
        setPanel({ error: 'loadingFailed' });
        return;
      }
      const inventory = audioInventory(result.value, caseId);
      setPanel(inventory ? { inventory } : null);
    } catch {
      if (!signal.aborted) setPanel({ error: 'loadingFailed' });
    }
  }
  useEffect(() => {
    void load();
  }, [scope]);
  function stop() {
    media.retire();
    setActive(null);
  }
  async function listen(receipt: AudioReceipt) {
    const player = audio.current;
    const region = player?.parentElement;
    if (!player || !region || document.hidden || region.closest('[hidden]'))
      return;
    const signal = media.begin();
    if (!signal) return;
    const { selection } = receipt;
    const { clipId } = selection;
    setActive({ clipId, playing: false });
    function end(error?: 'unavailable' | 'playFailed') {
      if (signal?.aborted) return;
      stop();
      if (error) setPanel({ error });
    }
    // A hidden mission may stay mounted. Do not retain or play its excerpt.
    const visibility = () => {
      if (document.hidden || region.closest('[hidden]')) end();
    };
    const observer = new MutationObserver(visibility);
    for (
      let node: HTMLElement | null = region;
      node;
      node = node.parentElement
    ) {
      observer.observe(node, { attributeFilter: ['hidden'] });
    }
    signal.addEventListener('abort', () => observer.disconnect(), {
      once: true,
    });
    document.addEventListener('visibilitychange', visibility, { signal });
    window.addEventListener('pagehide', () => end(), { signal });
    try {
      const result = await transport.download(signal, path + '/playback', {
        jsonBody: JSON.stringify(selection),
        maximumBytes: 44 + receipt.frames,
      });
      if (signal.aborted) return;
      if (result.status !== 'ok') {
        end(result.status === 'error' ? 'playFailed' : 'unavailable');
        return;
      }
      const valid = await matchesReceipt(result.value, receipt);
      if (signal.aborted) return;
      if (!valid) {
        end('playFailed');
        return;
      }
      const url = URL.createObjectURL(result.value);
      // One click, one authorized response. A second click must reauthorize.
      signal.addEventListener(
        'abort',
        () => {
          player.pause();
          player.removeAttribute('src');
          player.load();
          URL.revokeObjectURL(url);
        },
        { once: true },
      );
      player.addEventListener('ended', () => end(), { signal });
      player.addEventListener('error', () => end('playFailed'), { signal });
      player.src = url;
      await player.play();
      if (!signal.aborted) setActive({ clipId, playing: true });
    } catch {
      end('playFailed');
    }
  }
  if (!panel) return null;
  const inventory = 'inventory' in panel ? panel.inventory : null;
  return (
    <section className="clarity-case-audio" aria-labelledby={title}>
      <div className="clarity-case-audio-heading">
        <h6 id={title}>
          <AudioLines size={18} aria-hidden="true" />
          {t('title')}
        </h6>
        {inventory && (
          <>
            <ClarityBadge tone="accent">
              {formatMessage(t('revision'), { n: inventory.revision })}
            </ClarityBadge>
            <span className="clarity-agent-meta" title={inventory.sha256}>
              {formatMessage(t('digest'), {
                prefix: inventory.sha256.slice(0, 12),
              })}
            </span>
          </>
        )}
      </div>
      {'error' in panel && (
        <div className="clarity-case-audio-entry">
          <p className="clarity-agent-alert" role="alert">
            {t(panel.error)}
          </p>
          <ClarityButton size="small" onClick={() => void load()}>
            <RefreshCw size={15} aria-hidden="true" />
            {t('retry')}
          </ClarityButton>
        </div>
      )}
      {inventory && (
        <>
          {inventory.receipts.length > 0 && (
            <p className="clarity-agent-note">{t('notice')}</p>
          )}
          {inventory.receipts.length === 0 && (
            <p className="clarity-agent-note">{t('empty')}</p>
          )}
          {inventory.receipts.map((receipt) => {
            const {
              selection: { clipId, startMs, endMs },
              clipStartMs: offset,
            } = receipt;
            const interval =
              position(offset + startMs) + '–' + position(offset + endMs);
            const current = active?.clipId === clipId;
            return (
              <div key={clipId} className="clarity-case-audio-entry">
                {current ? (
                  <ClarityButton variant="soft" onClick={stop}>
                    <Square size={15} aria-hidden="true" />
                    {t('stop')}
                  </ClarityButton>
                ) : (
                  <ClarityButton
                    variant="soft"
                    onClick={() => void listen(receipt)}
                  >
                    <Play size={15} aria-hidden="true" />
                    {formatMessage(t('listen'), { interval })}
                  </ClarityButton>
                )}
                {current && (
                  <strong aria-live="polite">
                    {active.playing ? interval : t('pending')}
                  </strong>
                )}
                <span className="clarity-agent-meta">
                  {formatMessage(t('clock'), {
                    offset: position(offset),
                    local: position(startMs),
                  })}
                </span>
              </div>
            );
          })}
          {inventory.truncated && (
            <p className="clarity-agent-note">{t('truncated')}</p>
          )}
          <audio ref={audio} preload="none" />
        </>
      )}
    </section>
  );
}
