import { MAX_BACKUP_BYTES } from "../store/data-backup";

interface BackupReader {
  read(file: File, onLoad: (json: string) => void, onError: () => void): void;
  abort(): void;
}

function browserReader(): BackupReader {
  const reader = new FileReader();
  return {
    read(file, onLoad, onError) {
      reader.onload = () => typeof reader.result === "string" ? onLoad(reader.result) : onError();
      reader.onerror = onError;
      reader.readAsText(file);
    },
    abort() {
      reader.onload = null;
      reader.onerror = null;
      if (reader.readyState === FileReader.LOADING) reader.abort();
    },
  };
}

interface BackupFileImportOptions {
  getOwner: () => string;
  subscribeOwner: (onChange: () => void) => () => void;
  importBackup: (json: string) => void;
  onSuccess: () => void;
  onError: (message: string) => void;
  createReader?: () => BackupReader;
}

export function createBackupFileImporter(options: BackupFileImportOptions) {
  let revision = 0;
  let active: BackupReader | null = null;
  let disposed = false;
  let observedOwner = options.getOwner();

  function cancel() {
    ++revision;
    const reader = active;
    active = null;
    reader?.abort();
  }

  const unsubscribe = options.subscribeOwner(() => {
    const owner = options.getOwner();
    if (owner !== observedOwner) {
      observedOwner = owner;
      cancel();
    }
  });

  return {
    read(file: File) {
      cancel();
      if (disposed) return;
      if (file.size > MAX_BACKUP_BYTES) {
        options.onError("备份文件不能超过 10 MiB");
        return;
      }
      const owner = options.getOwner();
      const selected = revision;
      const reader = (options.createReader ?? browserReader)();
      active = reader;
      // Aborting a reader does not retract callbacks already queued by the browser.
      const current = () => !disposed && revision === selected && active === reader && options.getOwner() === owner;
      const failed = (message: string) => {
        if (!current()) return;
        active = null;
        options.onError(message);
      };
      try {
        reader.read(file, json => {
          if (!current()) return;
          active = null;
          try {
            options.importBackup(json);
            options.onSuccess();
          } catch (error) {
            options.onError(error instanceof Error ? error.message : "文件格式不正确");
          }
        }, () => failed("无法读取文件"));
      } catch (error) {
        failed(error instanceof Error ? error.message : "无法读取文件");
      }
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      cancel();
      unsubscribe();
    },
  };
}
