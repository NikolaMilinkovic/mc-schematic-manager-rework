import { selectFiles, type SelectedFile } from "./entityFiles";

export type FileImport = { jobs: SelectedFile[]; folders: string[]; skipped?: number };
export type ImportLimits = { maxFiles: number; maxBytes: number; maxTotal: number; existingFiles?: string[]; existingFolders?: string[] };
const maxFolders = 100;
export function parentFolders(path: string) {
  const parts = path.split("/");
  return parts.slice(0, -1).map((_, i) => parts.slice(0, i + 1).join("/"));
}
export function safeImportPath(path: string) {
  if (!path || path.length > 500 || (/[\\:]/.test(path) || [...path].some(char => char.charCodeAt(0) < 32 || char.charCodeAt(0) === 127)) || path.split("/").some(part => !part || part === "." || part === ".." || part !== part.trim())) throw new Error("Each file and folder needs a safe relative path.");
}
export function validateImport(jobs: SelectedFile[], folders: string[], limits: ImportLimits) {
  if (jobs.length > limits.maxFiles || jobs.some(job => job.file.size < 1 || job.file.size > limits.maxBytes) || jobs.reduce((sum, job) => sum + job.file.size, 0) > limits.maxTotal) throw new Error(`Choose up to ${limits.maxFiles} files within the file and total size limits.`);
  if (folders.length > maxFolders) throw new Error(`Choose up to ${maxFolders} folders.`);
  [...folders, ...jobs.map(job => job.path)].forEach(safeImportPath);
  const paths = jobs.map(job => job.path.toLowerCase()), directories = new Set(folders.map(path => path.toLowerCase()));
  if (new Set(paths).size !== paths.length || paths.some(path => directories.has(path) || parentFolders(path).some(parent => paths.includes(parent)))) throw new Error("Files and folders cannot share a path. Check the selected folder structure.");
}
// Preserve the first file at each path, and never replace an existing file or directory.
export function prepareImport(selection: FileImport, existingFiles: string[] = [], existingFolders: string[] = []): FileImport {
  const occupied = existingFiles.map(path => path.toLowerCase());
  const knownFolders = new Set(existingFolders.map(path => path.toLowerCase()));
  const directories = [...new Set(selection.folders)];
  const folders = directories.filter(path => !knownFolders.has(path.toLowerCase()) && !occupied.some(file => path.toLowerCase() === file || path.toLowerCase().startsWith(file + "/")));
  const jobs: SelectedFile[] = [];
  let skipped = selection.skipped ?? 0;
  for (const job of selection.jobs) {
    safeImportPath(job.path);
    if (job.uploadId || job.intent || job.state === "attached") { jobs.push(job); occupied.push(job.path.toLowerCase()); continue; }
    const path = job.path.toLowerCase();
    if (occupied.some(file => path === file || path.startsWith(file + "/") || file.startsWith(path + "/")) || [...knownFolders, ...directories.map(path => path.toLowerCase())].some(folder => folder === path || folder.startsWith(path + "/"))) { skipped++; continue; }
    occupied.push(path); jobs.push(job);
  }
  return { jobs, folders, skipped };
}
export function importFiles(files: File[], directory: string, limits: ImportLimits): FileImport {
  const jobs = selectFiles(files, directory), folders = [...new Set(jobs.flatMap(job => parentFolders(job.path)))];
  const result = prepareImport({ jobs, folders }, limits.existingFiles, limits.existingFolders);
  validateImport(result.jobs, result.folders, limits);
  return result;
}

// Capture entries synchronously: DataTransfer access ends after the drop handler.
export async function importDrop(transfer: DataTransfer, directory: string, limits: ImportLimits): Promise<FileImport> {
  const items = [...transfer.items].filter(item => item.kind === "file");
  const sources = items.map(item => ({ entry: item.webkitGetAsEntry?.(), file: item.getAsFile() }));
  const fallback = [...transfer.files];
  if (!sources.some(source => source.entry)) return importFiles(fallback, directory, limits);
  const jobs: SelectedFile[] = [], folders = new Set<string>();
  let total = 0, skipped = 0;
  const seen = new Set(limits.existingFiles?.map(path => path.toLowerCase()));
  const knownFolders = new Set(limits.existingFolders?.map(path => path.toLowerCase()));
  function addFolder(path: string) {
    safeImportPath(path);
    for (const folder of [...parentFolders(path), path]) folders.add(folder);
    if ([...folders].filter(folder => !knownFolders.has(folder.toLowerCase())).length > maxFolders) throw new Error(`Choose up to ${maxFolders} folders.`);
  }
  function addFile(file: File, path: string) {
    safeImportPath(path);
    const key = path.toLowerCase();
    if ([...seen].some(existing => key === existing || key.startsWith(existing + "/") || existing.startsWith(key + "/"))) { skipped++; return; }
    seen.add(key);
    total += file.size;
    if (jobs.length >= limits.maxFiles || file.size < 1 || file.size > limits.maxBytes || total > limits.maxTotal) throw new Error("Folder contents exceed the file count or size limits.");
    for (const parent of parentFolders(path)) addFolder(parent);
    const [job] = selectFiles([file]); jobs.push({ ...job, path });
  }
  async function walk(entry: FileSystemEntry, parent: string) {
    const path = [parent, entry.name].filter(Boolean).join("/").normalize("NFC");
    safeImportPath(path);
    if (entry.isFile) {
      const file = await new Promise<File>((resolve, reject) => (entry as FileSystemFileEntry).file(resolve, reject));
      addFile(file, path);
    } else if (entry.isDirectory) {
      addFolder(path);
      const reader = (entry as FileSystemDirectoryEntry).createReader();
      while (true) {
        const entries = await new Promise<FileSystemEntry[]>((resolve, reject) => reader.readEntries(resolve, reject));
        if (!entries.length) break;
        for (const child of entries) await walk(child, path);
      }
    } else throw new Error("Could not read a dropped folder entry.");
  }
  for (const source of sources) {
    if (source.entry) await walk(source.entry, directory);
    else if (source.file) addFile(source.file, [directory, source.file.webkitRelativePath || source.file.name].filter(Boolean).join("/").normalize("NFC"));
    else throw new Error("Could not read a dropped file.");
  }
  const result = prepareImport({ jobs, folders: [...folders], skipped }, limits.existingFiles, limits.existingFolders);
  validateImport(jobs, result.folders, limits);
  return result;
}
