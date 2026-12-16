// 伺服器 API（src/site.js）回傳的資料形狀
export interface ModuleInfo { id: string; label: string; count: number }

export interface Meta {
  vaultName: string;
  modules: ModuleInfo[];
  notes: number;
  links: number;
  broken: number;
  orphans: number;
  unreadable: number;
}

export interface NoteSummary {
  id: string;
  path: string;
  title: string;
  module: string;
  tags: string[];
  summary: string | null;
  created: string | null;
  updated: string | null;
  degree: number;
  orphan: boolean;
  broken: number;
}

export interface LinkRef { id: string; title: string; module: string }

export interface NoteDetail extends NoteSummary {
  outlinks: LinkRef[];
  backlinks: LinkRef[];
  secondDegree: (LinkRef & {via: number})[];
  brokenLinks: {target: string; line: number}[];
  /** 內文；[[連結]] 已由伺服器換成 HTML（程式碼裡的保持原樣） */
  markdown: string;
}

export interface SearchHit { id: string; title: string; module: string; snippet: string }

export interface Health {
  broken: (LinkRef & {path: string; line: number; raw: string; target: string})[];
  orphans: LinkRef[];
  unreadable: {path: string; reason: string}[];
}
