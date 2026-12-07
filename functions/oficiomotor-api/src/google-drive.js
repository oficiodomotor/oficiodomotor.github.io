const DRIVE_API = "https://www.googleapis.com/drive/v3";
const DRIVE_UPLOAD_API = "https://www.googleapis.com/upload/drive/v3";

export class GoogleDriveError extends Error {
  constructor(message, status = 500, code = "drive_error") {
    super(message);
    this.name = "GoogleDriveError";
    this.status = status;
    this.code = code;
  }
}

function safeSessionUri(value) {
  try {
    const url = new URL(value);
    return url.protocol === "https:" &&
      url.hostname === "www.googleapis.com" &&
      url.pathname.startsWith("/upload/drive/v3/files")
      ? url.toString()
      : null;
  } catch {
    return null;
  }
}

function safeFilename(value) {
  const name = String(value ?? "")
    .replace(/[\\/]/g, "_")
    .replace(/[\u0000-\u001f\u007f]/g, "")
    .trim();
  return (name || "arquivo") .slice(0, 240);
}

function quoteQueryValue(value) {
  return String(value).replace(/\\/g, "\\\\").replace(/'/g, "\\'");
}

export class GoogleDriveClient {
  constructor({ env = process.env, fetchImpl = globalThis.fetch } = {}) {
    this.env = env;
    this.fetchImpl = fetchImpl;
    this.cachedToken = null;
    this.tokenExpiresAt = 0;
  }

  isConfigured() {
    return Boolean(
      this.env.GOOGLE_DRIVE_CLIENT_ID &&
      this.env.GOOGLE_DRIVE_CLIENT_SECRET &&
      this.env.GOOGLE_DRIVE_REFRESH_TOKEN,
    );
  }

  async accessToken() {
    if (!this.isConfigured()) {
      throw new GoogleDriveError(
        "Google Drive ainda não foi conectado.",
        503,
        "drive_not_configured",
      );
    }

    if (this.cachedToken && Date.now() < this.tokenExpiresAt - 60_000) {
      return this.cachedToken;
    }

    let response;
    try {
      response = await this.fetchImpl("https://oauth2.googleapis.com/token", {
        method: "POST",
        headers: { "content-type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({
          client_id: this.env.GOOGLE_DRIVE_CLIENT_ID,
          client_secret: this.env.GOOGLE_DRIVE_CLIENT_SECRET,
          refresh_token: this.env.GOOGLE_DRIVE_REFRESH_TOKEN,
          grant_type: "refresh_token",
        }),
      });
    } catch {
      throw new GoogleDriveError(
        "Não foi possível conectar ao serviço do Google Drive.",
        503,
        "drive_auth_network_error",
      );
    }

    let payload = {};
    try { payload = await response.json(); } catch {}
    if (!response.ok || typeof payload.access_token !== "string") {
      const status = response.status === 400 || response.status === 401 ? 503 : 502;
      const code = payload.error === "invalid_grant"
        ? "drive_reauthorization_required"
        : "drive_auth_failed";
      throw new GoogleDriveError(
        code === "drive_reauthorization_required"
          ? "A autorização do Google Drive expirou ou foi revogada. É necessário reconectar a conta."
          : "O Google Drive recusou a autenticação.",
        status,
        code,
      );
    }

    this.cachedToken = payload.access_token;
    this.tokenExpiresAt = Date.now() + Math.max(60, Number(payload.expires_in) || 3600) * 1000;
    return this.cachedToken;
  }

  async request(url, options = {}) {
    const token = await this.accessToken();
    let response;
    try {
      response = await this.fetchImpl(url, {
        ...options,
        headers: {
          ...(options.headers || {}),
          authorization: "Bearer " + token,
        },
      });
    } catch {
      throw new GoogleDriveError(
        "Não foi possível conectar ao Google Drive.",
        503,
        "drive_network_error",
      );
    }

    if (!response.ok) {
      let payload = {};
      try { payload = await response.json(); } catch {}
      const status = response.status === 401 ? 503 :
        response.status === 403 ? 503 :
        response.status === 404 ? 404 : 502;
      const code = response.status === 401
        ? "drive_reauthorization_required"
        : response.status === 403
          ? "drive_permission_or_quota_error"
          : response.status === 404
            ? "drive_file_not_found"
            : "drive_api_error";
      throw new GoogleDriveError(
        code === "drive_reauthorization_required"
          ? "A autorização do Google Drive precisa ser renovada."
          : code === "drive_permission_or_quota_error"
            ? "O Google Drive recusou a operação por permissão ou cota."
            : code === "drive_file_not_found"
              ? "Arquivo do Google Drive não encontrado."
              : "O Google Drive não conseguiu concluir a operação.",
        status,
        code,
      );
    }

    return response;
  }

  async getQuota() {
    const url = DRIVE_API + "/about?fields=" +
      encodeURIComponent("storageQuota(limit,usage,usageInDrive)");
    const response = await this.request(url);
    const payload = await response.json();
    const limit = Number(payload.storageQuota?.limit);
    const usage = Number(payload.storageQuota?.usage);
    const usageInDrive = Number(payload.storageQuota?.usageInDrive);
    return {
      limitBytes: Number.isFinite(limit) ? limit : null,
      usageBytes: Number.isFinite(usage) ? usage : null,
      usageInDriveBytes: Number.isFinite(usageInDrive) ? usageInDrive : null,
      remainingBytes: Number.isFinite(limit) && Number.isFinite(usage)
        ? Math.max(0, limit - usage)
        : null,
    };
  }

  async findManagedFolder(name) {
    const q = [
      "name='" + quoteQueryValue(name) + "'",
      "mimeType='application/vnd.google-apps.folder'",
      "trashed=false",
    ].join(" and ");
    const params = new URLSearchParams({
      q,
      pageSize: "20",
      fields: "files(id,name,mimeType,parents)",
      spaces: "drive",
    });
    const response = await this.request(DRIVE_API + "/files?" + params.toString());
    const payload = await response.json();
    const match = (payload.files || []).find(
      (item) =>
        item.name === name &&
        item.mimeType === "application/vnd.google-apps.folder" &&
        typeof item.id === "string",
    );
    return match || null;
  }

  async ensureFolder(name) {
    const safeName = safeFilename(name);
    const existing = await this.findManagedFolder(safeName);
    if (existing) return existing.id;

    const response = await this.request(DRIVE_API + "/files?fields=id,name,mimeType,parents", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        name: safeName,
        mimeType: "application/vnd.google-apps.folder",
        parents: ["root"],
        appProperties: {
          managedBy: "oficio-do-motor",
          folderPurpose: safeName,
        },
      }),
    });
    const created = await response.json();
    if (typeof created.id !== "string") {
      throw new GoogleDriveError(
        "O Google Drive não retornou o identificador da pasta.",
        502,
        "drive_folder_create_failed",
      );
    }
    return created.id;
  }

  async ensureManagedFolders() {
    const [filesFolderId, backupsFolderId] = await Promise.all([
      this.ensureFolder("OFICIO_MOTOR_ARQUIVOS"),
      this.ensureFolder("OFICIO_MOTOR_BACKUPS_APP"),
    ]);
    return { filesFolderId, backupsFolderId };
  }

  async initiateResumableUpload({
    folderId,
    fileName,
    mimeType,
    sizeBytes,
    checksumSha256,
    workshopId,
    orderId,
  }) {
    if (!folderId || !Number.isSafeInteger(sizeBytes) || sizeBytes <= 0) {
      throw new GoogleDriveError(
        "Metadados de upload inválidos.",
        422,
        "invalid_upload_metadata",
      );
    }
    if (!/^[a-z0-9.+-]+\/[a-z0-9.+-]+$/i.test(String(mimeType))) {
      throw new GoogleDriveError(
        "Tipo de arquivo inválido.",
        422,
        "invalid_mime_type",
      );
    }

    const url = DRIVE_UPLOAD_API +
      "/files?uploadType=resumable&fields=" +
      encodeURIComponent("id,name,mimeType,size,md5Checksum,parents");
    const response = await this.request(url, {
      method: "POST",
      headers: {
        "content-type": "application/json; charset=UTF-8",
        "x-upload-content-type": mimeType,
        "x-upload-content-length": String(sizeBytes),
      },
      body: JSON.stringify({
        name: safeFilename(fileName),
        mimeType,
        parents: [folderId],
        appProperties: {
          managedBy: "oficio-do-motor",
          workshopId: String(workshopId),
          orderId: String(orderId),
          checksumSha256: String(checksumSha256 || ""),
        },
      }),
    });

    const sessionUri = safeSessionUri(response.headers.get("location"));
    if (!sessionUri) {
      throw new GoogleDriveError(
        "O Google Drive não iniciou uma sessão segura de upload.",
        502,
        "drive_upload_session_missing",
      );
    }
    return sessionUri;
  }

  async uploadChunk({ sessionUri, startByte, totalBytes, bytes }) {
    const safeUri = safeSessionUri(sessionUri);
    if (!safeUri) {
      throw new GoogleDriveError(
        "Sessão de upload inválida.",
        422,
        "invalid_upload_session",
      );
    }
    const body = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
    if (
      !Number.isSafeInteger(startByte) ||
      !Number.isSafeInteger(totalBytes) ||
      startByte < 0 ||
      totalBytes <= startByte ||
      body.byteLength === 0 ||
      startByte + body.byteLength > totalBytes
    ) {
      throw new GoogleDriveError(
        "Bloco de upload inválido.",
        422,
        "invalid_upload_chunk",
      );
    }

    const isFinalChunk = startByte + body.byteLength === totalBytes;
    const blockSize = 256 * 1024;
    if (!isFinalChunk && body.byteLength % blockSize !== 0) {
      throw new GoogleDriveError(
        "Blocos intermediários precisam ter múltiplos de 256 KiB.",
        422,
        "invalid_upload_chunk_size",
      );
    }

    const endByte = startByte + body.byteLength - 1;
    const token = await this.accessToken();
    let response;
    try {
      response = await this.fetchImpl(safeUri, {
        method: "PUT",
        headers: {
          authorization: "Bearer " + token,
          "content-length": String(body.byteLength),
          "content-range": "bytes " + startByte + "-" + endByte + "/" + totalBytes,
        },
        body,
      });
    } catch {
      throw new GoogleDriveError(
        "A conexão caiu durante o upload. O bloco poderá ser retomado.",
        503,
        "drive_upload_interrupted",
      );
    }

    if (response.status === 308) {
      const range = response.headers.get("range") || "";
      const match = range.match(/bytes=0-(\d+)/i);
      const nextByte = match ? Number(match[1]) + 1 : 0;
      return { complete: false, nextByte };
    }
    if (response.status === 200 || response.status === 201) {
      const file = await response.json();
      if (typeof file.id !== "string") {
        throw new GoogleDriveError(
          "O Google Drive terminou o upload sem retornar o arquivo.",
          502,
          "drive_upload_result_missing",
        );
      }
      return {
        complete: true,
        nextByte: totalBytes,
        file: {
          id: file.id,
          name: file.name,
          mimeType: file.mimeType,
          size: Number(file.size),
          md5Checksum: file.md5Checksum || null,
        },
      };
    }
    if (response.status === 404 || response.status === 410) {
      throw new GoogleDriveError(
        "A sessão de upload expirou. Inicie um novo envio.",
        409,
        "drive_upload_session_expired",
      );
    }
    throw new GoogleDriveError(
      "O Google Drive não aceitou o bloco de upload.",
      502,
      "drive_upload_chunk_failed",
    );
  }

  async getUploadStatus({ sessionUri, totalBytes }) {
    const safeUri = safeSessionUri(sessionUri);
    if (!safeUri || !Number.isSafeInteger(totalBytes) || totalBytes <= 0) {
      throw new GoogleDriveError(
        "Sessão de upload inválida.",
        422,
        "invalid_upload_session",
      );
    }

    const token = await this.accessToken();
    let response;
    try {
      response = await this.fetchImpl(safeUri, {
        method: "PUT",
        headers: {
          authorization: "Bearer " + token,
          "content-length": "0",
          "content-range": "bytes */" + totalBytes,
        },
      });
    } catch {
      throw new GoogleDriveError(
        "Não foi possível consultar o estado do upload.",
        503,
        "drive_upload_status_unavailable",
      );
    }

    if (response.status === 308) {
      const range = response.headers.get("range") || "";
      const match = range.match(/bytes=0-(\d+)/i);
      return {
        complete: false,
        nextByte: match ? Number(match[1]) + 1 : 0,
      };
    }
    if (response.status === 200 || response.status === 201) {
      const file = await response.json();
      return {
        complete: true,
        nextByte: totalBytes,
        file: {
          id: file.id,
          name: file.name,
          mimeType: file.mimeType,
          size: Number(file.size),
          md5Checksum: file.md5Checksum || null,
        },
      };
    }
    if (response.status === 404 || response.status === 410) {
      throw new GoogleDriveError(
        "A sessão de upload expirou. Inicie um novo envio.",
        409,
        "drive_upload_session_expired",
      );
    }
    throw new GoogleDriveError(
      "O Google Drive não conseguiu consultar o upload.",
      502,
      "drive_upload_status_failed",
    );
  }

  async downloadFile(fileId) {
    if (!/^[a-zA-Z0-9_-]{10,200}$/.test(String(fileId))) {
      throw new GoogleDriveError("Identificador de arquivo inválido.", 422, "invalid_file_id");
    }
    const response = await this.request(
      DRIVE_API + "/files/" + encodeURIComponent(fileId) + "?alt=media",
    );
    return {
      bytes: new Uint8Array(await response.arrayBuffer()),
      contentType: response.headers.get("content-type") || "application/octet-stream",
    };
  }

  async deleteFile(fileId) {
    if (!/^[a-zA-Z0-9_-]{10,200}$/.test(String(fileId))) {
      throw new GoogleDriveError("Identificador de arquivo inválido.", 422, "invalid_file_id");
    }
    await this.request(DRIVE_API + "/files/" + encodeURIComponent(fileId), {
      method: "DELETE",
    });
  }
}

export function getDriveClient(options = {}) {
  const client = new GoogleDriveClient(options);
  if (!client.isConfigured()) {
    throw new GoogleDriveError(
      "Google Drive ainda não foi conectado.",
      503,
      "drive_not_configured",
    );
  }
  return client;
}
