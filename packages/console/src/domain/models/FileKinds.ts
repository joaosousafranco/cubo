/** How the viewer shows a file, from its extension: as the browser loads it (media, PDF, slides, a web page) or as text. */
export type FileKind = 'image' | 'video' | 'audio' | 'pdf' | 'slides' | 'html' | 'text';

const KINDS: Readonly<Record<string, FileKind>> = {
  png: 'image',
  jpg: 'image',
  jpeg: 'image',
  gif: 'image',
  webp: 'image',
  svg: 'image',
  bmp: 'image',
  avif: 'image',
  ico: 'image',
  mp4: 'video',
  m4v: 'video',
  webm: 'video',
  ogv: 'video',
  mov: 'video',
  mp3: 'audio',
  wav: 'audio',
  ogg: 'audio',
  oga: 'audio',
  m4a: 'audio',
  flac: 'audio',
  pdf: 'pdf',
  pptx: 'slides',
  pptm: 'slides',
  ppsx: 'slides',
  potx: 'slides',
  html: 'html',
  htm: 'html',
};

/** The highlight.js language of each extension; anything else is shown as plain text. */
const LANGUAGES: Readonly<Record<string, string>> = {
  cs: 'csharp',
  csx: 'csharp',
  ts: 'typescript',
  tsx: 'typescript',
  mts: 'typescript',
  cts: 'typescript',
  js: 'javascript',
  jsx: 'javascript',
  mjs: 'javascript',
  cjs: 'javascript',
  json: 'json',
  jsonc: 'json',
  html: 'xml',
  htm: 'xml',
  xml: 'xml',
  svg: 'xml',
  csproj: 'xml',
  fsproj: 'xml',
  props: 'xml',
  targets: 'xml',
  xaml: 'xml',
  css: 'css',
  scss: 'scss',
  less: 'less',
  py: 'python',
  sh: 'bash',
  bash: 'bash',
  zsh: 'bash',
  ps1: 'powershell',
  psm1: 'powershell',
  yml: 'yaml',
  yaml: 'yaml',
  md: 'markdown',
  markdown: 'markdown',
  sql: 'sql',
  java: 'java',
  kt: 'kotlin',
  kts: 'kotlin',
  go: 'go',
  rs: 'rust',
  swift: 'swift',
  c: 'c',
  h: 'c',
  cpp: 'cpp',
  cc: 'cpp',
  cxx: 'cpp',
  hpp: 'cpp',
  php: 'php',
  rb: 'ruby',
  ini: 'ini',
  toml: 'ini',
  editorconfig: 'ini',
  diff: 'diff',
  patch: 'diff',
};

const NAMES: Readonly<Record<string, string>> = { dockerfile: 'dockerfile', makefile: 'makefile' };

/** How the viewer reads a file from its path, and how it writes its size. */
export class FileKinds {
  private parts(path: string): { readonly name: string; readonly extension: string } {
    const name = path.slice(path.lastIndexOf('/') + 1).toLowerCase();
    const dot = name.lastIndexOf('.');
    return { name, extension: dot >= 0 ? name.slice(dot + 1) : '' };
  }

  kindOf(path: string): FileKind {
    return KINDS[this.parts(path).extension] ?? 'text';
  }

  /** The language to highlight a file in, or undefined for plain text. */
  languageOf(path: string): string | undefined {
    const { name, extension } = this.parts(path);
    return NAMES[name] ?? (name.startsWith('dockerfile') ? 'dockerfile' : LANGUAGES[extension]);
  }

  /** The file's name and the folder it is in, as a list shows them. */
  splitPath(path: string): { readonly name: string; readonly folder: string } {
    const slash = path.lastIndexOf('/');
    return { name: path.slice(slash + 1), folder: slash > 0 ? path.slice(0, slash) : '' };
  }

  /** Every folder that holds one of the paths, however deep: the tree marks them. */
  foldersOf(paths: readonly string[]): ReadonlySet<string> {
    const folders = new Set<string>();
    for (const path of paths) {
      const segments = path.split('/');
      for (let i = 1; i < segments.length; i += 1) folders.add(segments.slice(0, i).join('/'));
    }
    return folders;
  }

  /** Bytes as the viewer shows them: B, KB or MB. */
  formatSize(bytes: number): string {
    if (bytes < 1024) return `${bytes} B`;
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
    return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
  }
}
