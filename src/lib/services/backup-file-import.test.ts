import { waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { createBackupFileImporter } from "./backup-file-import";
import { MAX_BACKUP_BYTES } from "../store/data-backup";

function setup() {
  let owner = "account:a";
  let notify = () => {};
  const unsubscribe = vi.fn();
  const imports = vi.fn();
  const success = vi.fn();
  const error = vi.fn();
  const readers: {
    load: (json: string) => void;
    fail: () => void;
    abort: ReturnType<typeof vi.fn>;
  }[] = [];
  const importer = createBackupFileImporter({
    getOwner: () => owner,
    subscribeOwner: callback => { notify = callback; return unsubscribe; },
    importBackup: imports,
    onSuccess: success,
    onError: error,
    createReader: () => {
      const reader: (typeof readers)[number] = { load: () => {}, fail: () => {}, abort: vi.fn() };
      readers.push(reader);
      return {
        read: (_file, onLoad, onError) => { reader.load = onLoad; reader.fail = onError; },
        abort: reader.abort,
      };
    },
  });
  return { importer, imports, success, error, readers, unsubscribe,
    changeOwner: (next: string, announce = true) => { owner = next; if (announce) notify(); } };
}
const file = () => new File(["{}"], "backup.json", { type: "application/json" });

describe("backup file reading", () => {
  it("imports only the latest selection when files finish out of order", () => {
    const state = setup();
    state.importer.read(file());
    state.importer.read(file());
    expect(state.readers[0].abort).toHaveBeenCalledOnce();
    state.readers[1].load("backup B");
    state.readers[0].load("backup A");
    state.readers[0].fail();
    expect(state.imports.mock.calls).toEqual([["backup B"]]);
    expect(state.success).toHaveBeenCalledOnce();
    expect(state.error).not.toHaveBeenCalled();
    state.importer.dispose();
  });

  it("cancels the old selection even when the new file is too large", () => {
    const state = setup();
    state.importer.read(file());
    state.importer.read({ size: MAX_BACKUP_BYTES + 1 } as File);
    state.readers[0].load("old file");
    expect(state.readers[0].abort).toHaveBeenCalledOnce();
    expect(state.imports).not.toHaveBeenCalled();
    expect(state.error).toHaveBeenCalledWith("备份文件不能超过 10 MiB");
    state.importer.dispose();
  });

  it.each(["account:b", "guest"])("cancels an account-owned read when the owner becomes %s", owner => {
    const state = setup();
    state.importer.read(file());
    state.changeOwner(owner);
    expect(state.readers[0].abort).toHaveBeenCalledOnce();
    state.readers[0].load("account A data");
    state.readers[0].fail();
    expect(state.imports).not.toHaveBeenCalled();
    expect(state.success).not.toHaveBeenCalled();
    expect(state.error).not.toHaveBeenCalled();
    state.importer.dispose();
  });

  it("does not revive a read when the original owner returns", () => {
    const state = setup();
    state.importer.read(file());
    state.changeOwner("account:b");
    state.changeOwner("account:a");
    state.readers[0].load("old account A data");
    expect(state.imports).not.toHaveBeenCalled();
    state.importer.dispose();
  });

  it("rechecks the owner inside the callback even without a subscription notification", () => {
    const state = setup();
    state.importer.read(file());
    state.changeOwner("account:b", false);
    state.readers[0].load("account A data");
    expect(state.imports).not.toHaveBeenCalled();
    state.importer.dispose();
  });

  it("aborts and unsubscribes on unmount, ignoring queued callbacks and new reads", () => {
    const state = setup();
    state.importer.read(file());
    state.importer.dispose();
    state.readers[0].load("late data");
    state.readers[0].fail();
    state.importer.read(file());
    state.importer.dispose();
    expect(state.readers[0].abort).toHaveBeenCalledOnce();
    expect(state.unsubscribe).toHaveBeenCalledOnce();
    expect(state.readers).toHaveLength(1);
    expect(state.imports).not.toHaveBeenCalled();
    expect(state.success).not.toHaveBeenCalled();
    expect(state.error).not.toHaveBeenCalled();
  });

  it("reports current read failures once and ignores duplicate callbacks", () => {
    const state = setup();
    state.importer.read(file());
    state.readers[0].fail();
    state.readers[0].load("data after failure");
    expect(state.error).toHaveBeenCalledOnce();
    expect(state.error).toHaveBeenCalledWith("无法读取文件");
    expect(state.imports).not.toHaveBeenCalled();
    state.importer.dispose();
  });

  it("passes native FileReader text to the importer", async () => {
    const imports = vi.fn();
    const success = vi.fn();
    const error = vi.fn();
    const importer = createBackupFileImporter({ getOwner: () => "guest", subscribeOwner: () => () => {},
      importBackup: imports, onSuccess: success, onError: error });
    importer.read(new File(['{"data":"中文备份"}'], "backup.json"));
    await waitFor(() => expect(success).toHaveBeenCalledOnce());
    expect(imports).toHaveBeenCalledWith('{"data":"中文备份"}');
    expect(error).not.toHaveBeenCalled();
    importer.dispose();
  });
});
