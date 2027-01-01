import { useEffect, useRef, useState } from 'react';
import { invoke } from '@tauri-apps/api/core';
import { Files, History, Trash2 } from 'lucide-react';
import { translations, type Language } from '../locales/translations';
import { intlLocale } from '../locales/languages';
import { formatFileSize } from '../utils/fileSystem';
import { isTauriDesktop } from '../utils/nativeFileSystem';

interface Entry { path: string; size: number | null; modified: number | null }
interface Conflict { id: number; source: Entry; destination: Entry; replaceable: boolean }
interface Recovery { id: string; item: Entry; previous: boolean }
type Choice = 'both' | 'replace' | 'skip' | 'cancel';

const button = 'rounded-lg border border-neutral-700 bg-neutral-800 px-3 py-2 text-sm font-medium text-neutral-100 hover:bg-neutral-700 disabled:opacity-50';
const primary = 'rounded-lg border border-cyan-700 bg-cyan-950 px-3 py-2 text-sm font-semibold text-cyan-200 hover:bg-cyan-900';

function Details({ entry, label, language }: { entry: Entry; label: string; language: Language }) {
  const locale = intlLocale(language);
  return (
    <div className="min-w-0 rounded-lg border border-neutral-700 bg-neutral-950 p-3">
      <div className="text-xs font-semibold text-cyan-300">{label}</div>
      <p className="my-1 select-text text-sm font-medium break-all">{entry.path}</p>
      <p className="text-xs text-neutral-300">
        {entry.size === null ? translations[language].decisions.folder : formatFileSize(entry.size)}
        {entry.modified !== null && ' · ' + new Date(entry.modified).toLocaleString(locale)}
      </p>
    </div>
  );
}

export function TransferDialogs({ language, jobId, recoveryOpen, setRecoveryOpen, onRecovered }: {
  language: Language;
  jobId?: string;
  recoveryOpen: boolean;
  setRecoveryOpen: (value: boolean) => void;
  onRecovered: (path: string) => void;
}) {
  const t = translations[language];
  const d = t.decisions;
  const dialog = useRef<HTMLDialogElement>(null);
  const [conflict, setConflict] = useState<Conflict | null>(null);
  const [all, setAll] = useState(false);
  const [items, setItems] = useState<Recovery[]>([]);
  const [confirm, setConfirm] = useState<Recovery | null>(null);
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [saved, setSaved] = useState('');
  const firstScan = useRef(true);

  useEffect(() => {
    if (!isTauriDesktop() || (!firstScan.current && !recoveryOpen)) return;
    let active = true;
    setLoading(true);
    setError('');
    setConfirm(null);
    setSaved('');
    invoke<Recovery[]>('recovery_items').then(rows => {
      if (!active) return;
      setItems(rows);
      if (firstScan.current && rows.some(row => !row.previous)) setRecoveryOpen(true);
    }).catch(reason => {
      if (active) setError(String(reason));
    }).finally(() => {
      if (active) {
        firstScan.current = false;
        setLoading(false);
      }
    });
    return () => { active = false; };
  }, [recoveryOpen, setRecoveryOpen]);

  useEffect(() => {
    setConflict(null);
    setAll(false);
    if (!jobId || !isTauriDesktop()) return;
    let active = true;
    let timer: number;
    // Poll only the current job. A remounted renderer can read an outstanding
    // request without racing an event emitted by the worker.
    const check = async () => {
      try {
        const next = await invoke<Conflict | null>('transfer_conflict', { jobId });
        if (active) setConflict(current => current?.id === next?.id ? current : next);
      } catch (reason) {
        if (active) setError(String(reason));
      } finally {
        if (active) timer = window.setTimeout(check, 350);
      }
    };
    void check();
    return () => { active = false; window.clearTimeout(timer); };
  }, [jobId]);

  const visible = Boolean(conflict || recoveryOpen);
  useEffect(() => {
    const node = dialog.current;
    if (!visible || !node) return;
    node.showModal();
    node.querySelector<HTMLButtonElement>('[data-safe-choice]')?.focus();
    return () => node.close();
  }, [visible, conflict?.id]);

  async function answer(choice: Choice) {
    if (busy || !conflict || !jobId) return;
    setBusy(true);
    try {
      await invoke<boolean>('answer_transfer_conflict', { jobId, id: conflict.id, choice, all });
      setConflict(null);
      setAll(false);
      setError('');
    } catch (reason) {
      setError(String(reason));
    } finally {
      setBusy(false);
    }
  }

  async function resolve(row: Recovery, discard: boolean) {
    if (busy) return;
    setBusy(true);
    setError('');
    setSaved('');
    try {
      const path = await invoke<string>('resolve_recovery_item', { id: row.id, previous: row.previous, discard });
      setItems(current => current.filter(item => item !== row));
      setConfirm(null);
      if (path) {
        setSaved(path);
        onRecovered(path);
      }
    } catch (reason) {
      setError(String(reason));
    } finally {
      setBusy(false);
    }
  }

  if (!visible) return null;
  return (
    <dialog ref={dialog} aria-labelledby="transfer-decision-title"
      className="m-auto max-h-[85vh] w-[min(580px,94vw)] overflow-y-auto rounded-2xl border border-neutral-700 bg-neutral-900 p-5 text-neutral-100 shadow-2xl backdrop:bg-black/60"
      onKeyDown={event => event.stopPropagation()}
      onCancel={event => {
        event.preventDefault();
        if (busy) return;
        if (conflict) void answer('cancel');
        else if (confirm) setConfirm(null);
        else setRecoveryOpen(false);
      }}>
      <h2 id="transfer-decision-title" className="mb-4 flex items-center gap-2 text-lg font-semibold">
        {conflict ? <Files className="text-cyan-300" /> : <History className="text-cyan-300" />}
        {conflict ? d.conflict : d.recovery}
      </h2>
      <fieldset disabled={busy} className="min-w-0 space-y-3">
        {conflict ? <>
          <Details label={d.incoming} entry={conflict.source} language={language} />
          <Details label={d.existing} entry={conflict.destination} language={language} />
          <p className="text-sm text-neutral-300">{conflict.replaceable ? d.backup : d.folders}</p>
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={all} onChange={event => setAll(event.target.checked)} />
            {d.all}
          </label>
          <div className="flex flex-wrap justify-end gap-2">
            <button className={button} onClick={() => void answer('cancel')}>{t.operations.cancel}</button>
            <button className={button} onClick={() => void answer('skip')}>{d.skip}</button>
            {conflict.replaceable && <button className={button} onClick={() => void answer('replace')}>{d.replace}</button>}
            <button data-safe-choice className={primary} onClick={() => void answer('both')}>{d.both}</button>
          </div>
        </> : <>
          {loading ? <p>{t.operations.preparing}</p> : !error && <p className="text-sm text-neutral-300">{items.length ? d.help : d.empty}</p>}
          {saved && <p role="status" className="select-text text-sm break-all text-cyan-300">{d.saved.replace('{path}', () => saved)}</p>}
          {!loading && items.map(row => (
            <section key={row.id + String(row.previous)} className="space-y-2">
              <Details label={row.previous ? d.previous : d.partial} entry={row.item} language={language} />
              <div className="flex flex-wrap items-center justify-end gap-2">
                {confirm === row ? <>
                  <p className="text-sm">{d.confirm}</p>
                  <button className={button} onClick={() => setConfirm(null)}>{t.operations.cancel}</button>
                  <button className={button} onClick={() => void resolve(row, true)}>{d.recycle}</button>
                </> : <>
                  <button className={button} onClick={() => setConfirm(row)}><Trash2 className="mr-1 inline h-4 w-4" />{d.discard}</button>
                  <button className={primary} onClick={() => void resolve(row, false)}>{d.recover}</button>
                </>}
              </div>
            </section>
          ))}
          <div className="flex justify-end"><button data-safe-choice className={button} onClick={() => setRecoveryOpen(false)}>{d.close}</button></div>
        </>}
        {error && <p role="alert" className="text-sm break-all text-rose-300">{t.core.operationFailedWithReason.replace('{reason}', () => error)}</p>}
      </fieldset>
    </dialog>
  );
}
