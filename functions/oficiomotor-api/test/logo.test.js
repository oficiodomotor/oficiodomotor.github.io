import test from "node:test";
import assert from "node:assert/strict";
import {
  handleBusinessRoute,
  isKnownBusinessPath,
} from "../src/business.js";

const profile = {
  user: { id: "owner-1", nome: "Dono", papel: "dono" },
  oficina: { id: "office-1" },
  podeGravar: true,
};

function response() {
  const state = { result: null };
  const json = (_res, _req, body, status = 200) => {
    state.result = { body, status };
    return state.result;
  };
  return { state, json };
}

test("workshop logo endpoints are authenticated business paths", () => {
  assert.equal(isKnownBusinessPath("GET", "/workshop/logo"), true);
  assert.equal(isKnownBusinessPath("POST", "/workshop/logo"), true);
});

test("logo upload stores the private Drive file id and never returns it", async () => {
  let savedOffice = null;
  let uploadArgs = null;
  let deletedOld = null;
  const tables = {
    async getRow() {
      return {
        $id: "office-1",
        oficina_id: "office-1",
        logo_drive_file_id: "old_private_file_id",
      };
    },
    async updateRow(args) { savedOffice = args; },
  };
  const drive = {
    async initiateResumableUpload(args) {
      uploadArgs = args;
      return "https://www.googleapis.com/upload/drive/v3/files/session";
    },
    async uploadChunk(args) {
      assert.equal(args.startByte, 0);
      assert.equal(args.totalBytes, 4);
      return {
        complete: true,
        file: { id: "new_private_file_id", size: 4, mimeType: "image/png" },
      };
    },
    async deleteFile(id) { deletedOld = id; },
  };
  const { state, json } = response();
  await handleBusinessRoute({
    req: {
      method: "POST",
      path: "/workshop/logo",
      bodyJson: {
        mime_type: "image/png",
        bytes_base64: Buffer.from([1, 2, 3, 4]).toString("base64"),
      },
    },
    res: {},
    tables,
    profile,
    json,
    driveFactory: () => drive,
  });
  assert.equal(state.result.status, 200);
  assert.equal(state.result.body.logo_url, "data:image/png;base64,AQIDBA==");
  assert.equal("logo_drive_file_id" in state.result.body, false);
  assert.equal(savedOffice.data.logo_drive_file_id, "new_private_file_id");
  assert.equal(uploadArgs.folderId, process.env.GOOGLE_DRIVE_FILES_FOLDER_ID);
  assert.equal(deletedOld, "old_private_file_id");
});

test("logo read streams a private Drive object as a data URL", async () => {
  const tables = {
    async getRow() {
      return { $id: "office-1", logo_drive_file_id: "private_file_id" };
    },
  };
  const drive = {
    async downloadFile(id) {
      assert.equal(id, "private_file_id");
      return { bytes: new Uint8Array([1, 2, 3]), contentType: "image/png" };
    },
  };
  const { state, json } = response();
  await handleBusinessRoute({
    req: { method: "GET", path: "/workshop/logo" },
    res: {},
    tables,
    profile,
    json,
    driveFactory: () => drive,
  });
  assert.equal(state.result.body.logo_url, "data:image/png;base64,AQID");
});

test("logo upload rejects malformed base64 before contacting Drive", async () => {
  let contacted = false;
  const tables = {
    async getRow() { return { $id: "office-1", logo_drive_file_id: null }; },
  };
  const { json } = response();
  await assert.rejects(
    handleBusinessRoute({
      req: {
        method: "POST",
        path: "/workshop/logo",
        bodyJson: { mime_type: "image/png", bytes_base64: "not-base64!" },
      },
      res: {},
      tables,
      profile,
      json,
      driveFactory: () => {
        contacted = true;
        return {};
      },
    }),
    (error) => error.status === 422 && error.code === "invalid_logo_data",
  );
  assert.equal(contacted, false);
});

test("mechanic cannot replace a workshop logo", async () => {
  let contacted = false;
  const { json } = response();
  await assert.rejects(
    handleBusinessRoute({
      req: {
        method: "POST",
        path: "/workshop/logo",
        bodyJson: {
          mime_type: "image/png",
          bytes_base64: Buffer.from([1]).toString("base64"),
        },
      },
      res: {},
      tables: {},
      profile: {
        ...profile,
        user: { id: "mechanic-1", papel: "mecanico" },
      },
      json,
      driveFactory: () => {
        contacted = true;
        return {};
      },
    }),
    (error) => error.status === 403 && error.code === "owner_required",
  );
  assert.equal(contacted, false);
});


test("logo removal clears the database reference before deleting the private Drive file", async () => {
  let updated = null;
  let deleted = null;
  const tables = {
    async getRow() {
      return { $id: "office-1", logo_drive_file_id: "private-logo-id" };
    },
    async updateRow(args) { updated = args; },
  };
  const drive = {
    async deleteFile(id) { deleted = id; },
  };
  const { state, json } = response();
  await handleBusinessRoute({
    req: { method: "DELETE", path: "/workshop/logo" },
    res: {},
    tables,
    profile,
    json,
    driveFactory: () => drive,
  });
  assert.equal(state.result.body.removed, true);
  assert.equal(updated.data.logo_drive_file_id, null);
  assert.equal(deleted, "private-logo-id");
});
