import {useEffect, useState} from 'react';
import type {Health, Meta, NoteDetail, NoteSummary, SearchHit} from './types.ts';

export class NotFound extends Error {}

async function get<T>(url: string, signal?: AbortSignal): Promise<T> {
  const r = await fetch(url, {signal});
  if (r.status === 404) throw new NotFound(url);
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  return r.json() as Promise<T>;
}

export const enc = encodeURIComponent;

export const api = {
  meta: (s?: AbortSignal) => get<Meta>('/api/meta', s),
  notes: (s?: AbortSignal) => get<NoteSummary[]>('/api/notes', s),
  note: (id: string, s?: AbortSignal) => get<NoteDetail>(`/api/note?id=${enc(id)}`, s),
  search: (q: string, s?: AbortSignal) => get<SearchHit[]>(`/api/search?q=${enc(q)}`, s),
  health: (s?: AbortSignal) => get<Health>('/api/health', s)
};

export type Load<T> = {status: 'loading'} | {status: 'ok'; data: T} | {status: 'error'; error: unknown};

/** 依 deps 載入資料；deps 改變時取消前一次請求 */
export function useLoad<T>(fn: (signal: AbortSignal) => Promise<T>, deps: unknown[]): Load<T> {
  const [state, setState] = useState<Load<T>>({status: 'loading'});
  useEffect(() => {
    const ctrl = new AbortController();
    setState({status: 'loading'});
    fn(ctrl.signal).then(
      data => { if (!ctrl.signal.aborted) setState({status: 'ok', data}); },
      error => { if (!ctrl.signal.aborted) setState({status: 'error', error}); }
    );
    return () => ctrl.abort();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);
  return state;
}

/** 網址各段（只解碼一次）。筆記 id 含 /，網址裡寫成 %2F，路由函式庫解出來的參數不可靠，所以自己從原始網址取 */
export function pathSegments(): string[] {
  return window.location.pathname.split('/').slice(1).filter(Boolean).map(s => {
    try { return decodeURIComponent(s); } catch { return s; }
  });
}

export const noteHref = (id: string) => `/note/${enc(id)}`;
export const moduleHref = (module: string, id?: string) => `/m/${enc(module)}${id ? `/${enc(id)}` : ''}`;
export const tagHref = (tag: string) => `/tag/${enc(tag)}`;
