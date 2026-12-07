import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { handleBusinessRoute, isKnownBusinessPath } from "../src/business.js";

process.env.GOOGLE_DRIVE_FILES_FOLDER_ID = "files-folder";

const ownerProfile = {
  user: { id: "user-1", nome: "Dono", papel: "dono" },
  oficina: { id: "office-1" },
  podeGravar: true,
};

function makeResponse() {
  const state = { result: null };
  const json = (_res, _req, body, status = 200) => {
    state.result = { body, status };
    return state.result;
  };
  return { state, json };
}

function tokenHash(token) {
  return createHash("sha256").update(token, "utf8").digest("hex");
}

test("photo upload routes are protected business paths", () => {
  assert.equal(isKnownBusinessPath("POST", "/orders/order-1/photos/init"), true);
  assert.equal(isKnownBusinessPath("POST", "/photos/photo-1/chunk"), true);
  assert.equal(isKnownBusinessPath("POST", "/photos/photo-1/status"), true);
  assert.equal(isKnownBusinessPath("GET", "/photos/photo-1/content"), true);
  assert.equal(isKnownBusinessPath("DELETE", "/photos/photo-1"), true);
});

test("photo initialization stores the Drive session and token hash only on the server", async () => {
  const uploadToken = "a".repeat(43);
  let created;
  let initiated = false;
  const tables = {
    async getRow({ tableId, rowId }) {
      if (tableId === "6b15fc450003d4ba9d5c" && rowId === "order-1") {
        return { $id: "order-1", oficina_id: "office-1", status: "orcamento" };
      }
      return null;
    },
    async createRow(args) {
      created = args;
      return { $id: "photo-1", ...args.data };
    },
  };
  const driveFactory = () => ({
    async initiateResumableUpload(args) {
      initiated = true;
      assert.equal(args.folderId, "files-folder");
      assert.equal(args.orderId, "order-1");
      return "https://www.googleapis.com/upload/drive/v3/files?uploadType=resumable&upload_id=private-session";
    },
  });
  const { state, json } = makeResponse();

  await handleBusinessRoute({
    req: {
      method: "POST",
      path: "/orders/order-1/photos/init",
      headers: {},
      bodyJson: {
        nome_arquivo: "motor.jpg",
        mime_type: "image/jpeg",
        tamanho_bytes: 4096,
      },
    },
    res: {},
    tables,
    profile: ownerProfile,
    json,
    driveFactory,
  });

  assert.equal(initiated, true);
  assert.equal(state.result.status, 201);
  const data = state.result.body.data;
  assert.equal(data.photoId, "photo-1");
  assert.equal(data.uploadToken.length, 43);
  assert.equal(data.chunkSize, 1024 * 1024);
  assert.equal("drive_upload_session_uri" in data, false);
  assert.equal("drive_file_id" in data, false);
  assert.equal(created.data.upload_token_hash, tokenHash(data.uploadToken));
  assert.match(created.data.drive_upload_session_uri, /^https:\/\/www\.googleapis\.com\/upload\/drive\/v3/);
  assert.equal(created.data.oficina_id, "office-1");
  assert.equal(created.data.status_upload, "enviando");
});

test("photo initialization rejects a foreign workshop order before contacting Drive", async () => {
  let driveCalled = false;
  const tables = {
    async getRow() {
      return { $id: "order-foreign", oficina_id: "office-2", status: "orcamento" };
    },
  };
  const { json } = makeResponse();

  await assert.rejects(
    handleBusinessRoute({
      req: {
        method: "POST",
        path: "/orders/order-foreign/photos/init",
        headers: {},
        bodyJson: {
          nome_arquivo: "motor.jpg",
          mime_type: "image/jpeg",
          tamanho_bytes: 4096,
        },
      },
      res: {},
      tables,
      profile: ownerProfile,
      json,
      driveFactory: () => {
        driveCalled = true;
        return {};
      },
    }),
    (error) => error.status === 404 && error.code === "not_found",
  );
  assert.equal(driveCalled, false);
});

test("photo initialization rejects non-image types and files over 20 MB", async () => {
  const tables = {
    async getRow() {
      return { $id: "order-1", oficina_id: "office-1", status: "orcamento" };
    },
  };
  const { json } = makeResponse();
  const invoke = (body) => handleBusinessRoute({
    req: { method: "POST", path: "/orders/order-1/photos/init", headers: {}, bodyJson: body },
    res: {},
    tables,
    profile: ownerProfile,
    json,
    driveFactory: () => { throw new Error("Drive must not be called"); },
  });

  await assert.rejects(
    invoke({ nome_arquivo: "x.txt", mime_type: "text/plain", tamanho_bytes: 10 }),
    (error) => error.status === 422 && error.code === "invalid_photo_type",
  );
  await assert.rejects(
    invoke({ nome_arquivo: "x.jpg", mime_type: "image/jpeg", tamanho_bytes: 20 * 1024 * 1024 + 1 }),
    (error) => error.status === 413 && error.code === "photo_size_limit",
  );
});

test("chunk upload verifies the token and completes the private Drive file without returning its ID", async () => {
  const uploadToken = "b".repeat(43);
  let updated;
  let uploaded = false;
  const photo = {
    $id: "photo-1",
    oficina_id: "office-1",
    os_id: "order-1",
    status_upload: "enviando",
    tamanho_bytes: 4,
    mime_type: "image/jpeg",
    nome_arquivo: "foto.jpg",
    drive_upload_session_uri: "https://www.googleapis.com/upload/drive/v3/files?upload_id=private-session",
    upload_token_hash: tokenHash(uploadToken),
    upload_bytes_recebidos: 0,
    criado_em: new Date().toISOString(),
  };
  const tables = {
    async getRow({ tableId, rowId }) {
      if (tableId === "6b15fd8a00294c5f3c58" && rowId === "photo-1") return photo;
      if (tableId === "6b15fc450003d4ba9d5c" && rowId === "order-1") {
        return { $id: "order-1", oficina_id: "office-1", status: "orcamento" };
      }
      return null;
    },
    async updateRow(args) {
      updated = args;
      return { $id: args.rowId, ...args.data };
    },
  };
  const driveFactory = () => ({
    async getUploadStatus() {
      return { complete: false, nextByte: 0 };
    },
    async uploadChunk(args) {
      uploaded = true;
      assert.equal(args.startByte, 0);
      assert.equal(args.totalBytes, 4);
      assert.deepEqual(Array.from(args.bytes), [1, 2, 3, 4]);
      return {
        complete: true,
        file: {
          id: "private-drive-file-id",
          name: "foto.jpg",
          mimeType: "image/jpeg",
          size: 4,
        },
      };
    },
  });
  const { state, json } = makeResponse();

  await handleBusinessRoute({
    req: {
      method: "POST",
      path: "/photos/photo-1/chunk",
      headers: {},
      bodyJson: {
        upload_token: uploadToken,
        start_byte: 0,
        bytes_base64: Buffer.from([1, 2, 3, 4]).toString("base64"),
      },
    },
    res: {},
    tables,
    profile: ownerProfile,
    json,
    driveFactory,
  });

  assert.equal(uploaded, true);
  assert.equal(state.result.status, 200);
  assert.equal(state.result.body.data.complete, true);
  assert.equal(updated.data.drive_file_id, "private-drive-file-id");
  assert.equal(updated.data.status_upload, "pronto");
  assert.equal(updated.data.drive_upload_session_uri, null);
  assert.equal(photo.upload_token_hash, tokenHash(uploadToken));
  assert.equal(JSON.stringify(state.result.body).includes("private-drive-file-id"), false);
  assert.equal(JSON.stringify(state.result.body).includes("private-session"), false);
});

test("photo chunk upload rejects an invalid temporary token without contacting Drive", async () => {
  const photo = {
    $id: "photo-1",
    oficina_id: "office-1",
    os_id: "order-1",
    status_upload: "enviando",
    tamanho_bytes: 4,
    drive_upload_session_uri: "https://www.googleapis.com/upload/drive/v3/files?upload_id=private-session",
    upload_token_hash: tokenHash("c".repeat(43)),
  };
  const tables = {
    async getRow({ tableId }) {
      if (tableId === "6b15fd8a00294c5f3c58") return photo;
      return { $id: "order-1", oficina_id: "office-1" };
    },
  };
  const { json } = makeResponse();
  let driveCalled = false;

  await assert.rejects(
    handleBusinessRoute({
      req: {
        method: "POST",
        path: "/photos/photo-1/chunk",
        headers: {},
        bodyJson: {
          upload_token: "x".repeat(43),
          start_byte: 0,
          bytes_base64: Buffer.from([1, 2, 3, 4]).toString("base64"),
        },
      },
      res: {},
      tables,
      profile: ownerProfile,
      json,
      driveFactory: () => {
        driveCalled = true;
        return {};
      },
    }),
    (error) => error.status === 403 && error.code === "upload_token_invalid",
  );
  assert.equal(driveCalled, false);
});

test("a retry after a lost final response returns the completed photo without contacting Drive", async () => {
  const uploadToken = "d".repeat(43);
  const photo = {
    $id: "photo-1",
    oficina_id: "office-1",
    os_id: "order-1",
    status_upload: "pronto",
    tamanho_bytes: 4,
    nome_arquivo: "foto.jpg",
    mime_type: "image/jpeg",
    drive_file_id: "private-drive-file-id",
    upload_token_hash: tokenHash(uploadToken),
  };
  const tables = {
    async getRow({ tableId }) {
      if (tableId === "6b15fd8a00294c5f3c58") return photo;
      return { $id: "order-1", oficina_id: "office-1", status: "orcamento" };
    },
  };
  let driveCalled = false;
  const { state, json } = makeResponse();

  await handleBusinessRoute({
    req: {
      method: "POST",
      path: "/photos/photo-1/chunk",
      headers: {},
      bodyJson: {
        upload_token: uploadToken,
        start_byte: 0,
        bytes_base64: Buffer.from([1, 2, 3, 4]).toString("base64"),
      },
    },
    res: {},
    tables,
    profile: ownerProfile,
    json,
    driveFactory: () => {
      driveCalled = true;
      return {};
    },
  });

  assert.equal(state.result.body.data.complete, true);
  assert.equal(state.result.body.data.duplicate, true);
  assert.equal(state.result.body.data.photo.status_upload, "pronto");
  assert.equal(driveCalled, false);
});

test("an upload older than 24 hours is marked failed and its token is revoked", async () => {
  const uploadToken = "e".repeat(43);
  const photo = {
    $id: "photo-1",
    oficina_id: "office-1",
    os_id: "order-1",
    status_upload: "enviando",
    tamanho_bytes: 4,
    drive_upload_session_uri: "https://www.googleapis.com/upload/drive/v3/files?upload_id=expired",
    upload_token_hash: tokenHash(uploadToken),
    criado_em: new Date(Date.now() - 25 * 60 * 60 * 1000).toISOString(),
  };
  let update;
  const tables = {
    async getRow({ tableId }) {
      if (tableId === "6b15fd8a00294c5f3c58") return photo;
      return { $id: "order-1", oficina_id: "office-1" };
    },
    async updateRow(args) { update = args; return args; },
  };
  const { json } = makeResponse();

  await assert.rejects(
    handleBusinessRoute({
      req: {
        method: "POST",
        path: "/photos/photo-1/status",
        headers: {},
        bodyJson: { upload_token: uploadToken },
      },
      res: {},
      tables,
      profile: ownerProfile,
      json,
      driveFactory: () => { throw new Error("Drive must not be contacted"); },
    }),
    (error) => error.status === 410 && error.code === "upload_expired",
  );
  assert.equal(update.data.status_upload, "falhou");
  assert.equal(update.data.drive_upload_session_uri, null);
  assert.equal(update.data.upload_token_hash, null);
});
