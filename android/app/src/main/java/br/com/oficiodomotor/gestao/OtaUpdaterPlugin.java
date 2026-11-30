package br.com.oficiodomotor.gestao;

import android.content.SharedPreferences;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.BufferedInputStream;
import java.io.BufferedOutputStream;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.security.MessageDigest;
import java.util.Locale;
import java.util.zip.ZipEntry;
import java.util.zip.ZipInputStream;
import org.json.JSONObject;

@CapacitorPlugin(name = "OtaUpdater")
public class OtaUpdaterPlugin extends Plugin {
    private static final String MANIFEST_URL = "https://oficiodomotor.github.io/ota/android/latest.json";
    private static final String TRUSTED_HOST = "oficiodomotor.github.io";
    private static final String PREFS = "OficioMotorOta";
    private static final String VERSION_KEY = "installedVersion";
    private static final long MAX_DOWNLOAD = 150L * 1024L * 1024L;
    private static final long MAX_EXTRACTED = 250L * 1024L * 1024L;

    @PluginMethod
    public void installLatest(PluginCall call) {
        new Thread(() -> {
            String installedVersion = "";
            File existingDir = null;
            try {
                SharedPreferences prefs = getContext().getSharedPreferences(PREFS, 0);
                installedVersion = prefs.getString(VERSION_KEY, "");
                if (installedVersion.matches("[A-Za-z0-9._-]{1,80}")) {
                    File candidate = new File(new File(getContext().getFilesDir(), "ota"), installedVersion);
                    if (new File(candidate, "index.html").isFile()) existingDir = candidate;
                }

                try {
                    JSONObject manifest = new JSONObject(new String(readUrl(new URL(MANIFEST_URL + "?cache=" + System.currentTimeMillis()), 1024 * 1024), "UTF-8"));
                    String version = manifest.getString("version");
                    String bundleUrl = manifest.getString("url");
                    String expectedHash = manifest.getString("sha256").toLowerCase(Locale.ROOT);
                    if (!version.matches("[A-Za-z0-9._-]{1,80}")) throw new Exception("Versão OTA inválida.");
                    if (!expectedHash.matches("[a-f0-9]{64}")) throw new Exception("Hash OTA inválido.");

                    URL parsedBundleUrl = new URL(bundleUrl + "?v=" + version);
                    if (!"https".equals(parsedBundleUrl.getProtocol()) || !TRUSTED_HOST.equals(parsedBundleUrl.getHost())) {
                        throw new Exception("O endereço do pacote OTA não é confiável.");
                    }

                    if (!version.equals(installedVersion) || existingDir == null) {
                        File otaRoot = new File(getContext().getFilesDir(), "ota");
                        if (!otaRoot.exists() && !otaRoot.mkdirs()) throw new Exception("Não foi possível preparar a pasta de atualização.");
                        File zipFile = new File(otaRoot, version + ".zip.part");
                        File staging = new File(otaRoot, version + ".staging");
                        deleteRecursively(staging);
                        download(parsedBundleUrl, zipFile);
                        String actualHash = sha256(zipFile);
                        if (!expectedHash.equals(actualHash)) {
                            zipFile.delete();
                            throw new Exception("A verificação de integridade do pacote falhou.");
                        }
                        extractSafely(zipFile, staging);
                        zipFile.delete();
                        if (!new File(staging, "index.html").isFile()) {
                            deleteRecursively(staging);
                            throw new Exception("O pacote não contém o aplicativo web.");
                        }
                        File destination = new File(otaRoot, version);
                        deleteRecursively(destination);
                        if (!staging.renameTo(destination)) {
                            deleteRecursively(staging);
                            throw new Exception("Não foi possível ativar o pacote atualizado.");
                        }
                        prefs.edit().putString(VERSION_KEY, version).apply();
                        existingDir = destination;
                        installedVersion = version;
                    }

                    boolean precisaAtivar = existingDir != null
                        && !existingDir.getAbsolutePath().equals(bridge.getServerBasePath());
                    JSObject result = new JSObject();
                    result.put("updated", precisaAtivar);
                    if (precisaAtivar) result.put("path", existingDir.getAbsolutePath());
                    result.put("version", installedVersion);
                    call.resolve(result);
                } catch (Exception networkOrInstallError) {
                    if (existingDir != null && !existingDir.getAbsolutePath().equals(bridge.getServerBasePath())) {
                        JSObject fallback = new JSObject();
                        fallback.put("updated", true);
                        fallback.put("path", existingDir.getAbsolutePath());
                        fallback.put("version", installedVersion);
                        fallback.put("message", "Restaurando a última versão baixada.");
                        call.resolve(fallback);
                    } else if (networkOrInstallError instanceof java.io.IOException) {
                        JSObject noUpdate = new JSObject();
                        noUpdate.put("updated", false);
                        noUpdate.put("message", "Sem conexão para verificar atualizações. A versão instalada foi mantida.");
                        call.resolve(noUpdate);
                    } else {
                        throw networkOrInstallError;
                    }
                }
            } catch (Exception error) {
                call.reject("Falha na atualização: " + error.getMessage());
            }
        }).start();
    }

    private byte[] readUrl(URL url, int limit) throws Exception {
        if (!"https".equals(url.getProtocol()) || !TRUSTED_HOST.equals(url.getHost())) throw new Exception("Origem não autorizada.");
        HttpURLConnection connection = (HttpURLConnection) url.openConnection();
        connection.setConnectTimeout(12000);
        connection.setReadTimeout(20000);
        connection.setInstanceFollowRedirects(false);
        connection.setUseCaches(false);
        connection.setRequestProperty("Cache-Control", "no-cache");
        try {
            if (connection.getResponseCode() != 200) throw new java.io.IOException("Servidor de atualizações indisponível.");
            try (InputStream input = connection.getInputStream(); ByteArrayOutputStream output = new ByteArrayOutputStream()) {
                byte[] buffer = new byte[8192];
                int count;
                while ((count = input.read(buffer)) != -1) {
                    if (output.size() + count > limit) throw new Exception("Manifesto muito grande.");
                    output.write(buffer, 0, count);
                }
                return output.toByteArray();
            }
        } finally {
            connection.disconnect();
        }
    }

    private void download(URL url, File destination) throws Exception {
        HttpURLConnection connection = (HttpURLConnection) url.openConnection();
        connection.setConnectTimeout(15000);
        connection.setReadTimeout(30000);
        connection.setInstanceFollowRedirects(false);
        connection.setUseCaches(false);
        connection.setRequestProperty("Cache-Control", "no-cache");
        try {
            if (connection.getResponseCode() != 200) throw new java.io.IOException("Download OTA indisponível.");
            try (InputStream input = new BufferedInputStream(connection.getInputStream());
                 FileOutputStream output = new FileOutputStream(destination)) {
                byte[] buffer = new byte[16384];
                long total = 0;
                int count;
                while ((count = input.read(buffer)) != -1) {
                    total += count;
                    if (total > MAX_DOWNLOAD) throw new Exception("Pacote OTA excede o limite permitido.");
                    output.write(buffer, 0, count);
                }
            }
        } finally {
            connection.disconnect();
        }
    }

    private String sha256(File file) throws Exception {
        MessageDigest digest = MessageDigest.getInstance("SHA-256");
        try (InputStream input = new FileInputStream(file)) {
            byte[] buffer = new byte[16384];
            int count;
            while ((count = input.read(buffer)) != -1) digest.update(buffer, 0, count);
        }
        StringBuilder result = new StringBuilder();
        for (byte value : digest.digest()) result.append(String.format(Locale.ROOT, "%02x", value));
        return result.toString();
    }

    private void extractSafely(File zipFile, File destination) throws Exception {
        if (!destination.mkdirs()) throw new Exception("Não foi possível criar a pasta temporária.");
        String root = destination.getCanonicalPath() + File.separator;
        long total = 0;
        int entries = 0;
        try (ZipInputStream zip = new ZipInputStream(new BufferedInputStream(new FileInputStream(zipFile)))) {
            ZipEntry entry;
            byte[] buffer = new byte[16384];
            while ((entry = zip.getNextEntry()) != null) {
                if (++entries > 10000) throw new Exception("Pacote contém arquivos demais.");
                File outputFile = new File(destination, entry.getName());
                String canonical = outputFile.getCanonicalPath();
                if (!canonical.startsWith(root) && !(entry.isDirectory() && canonical.equals(destination.getCanonicalPath()))) throw new Exception("Pacote contém caminho inválido.");
                if (entry.isDirectory()) {
                    if (!outputFile.mkdirs() && !outputFile.isDirectory()) throw new Exception("Falha ao criar diretório.");
                } else {
                    File parent = outputFile.getParentFile();
                    if (!parent.mkdirs() && !parent.isDirectory()) throw new Exception("Falha ao criar diretório.");
                    try (BufferedOutputStream output = new BufferedOutputStream(new FileOutputStream(outputFile))) {
                        int count;
                        while ((count = zip.read(buffer)) != -1) {
                            total += count;
                            if (total > MAX_EXTRACTED) throw new Exception("Conteúdo OTA excede o limite permitido.");
                            output.write(buffer, 0, count);
                        }
                    }
                }
                zip.closeEntry();
            }
        } catch (Exception error) {
            deleteRecursively(destination);
            throw error;
        }
    }

    private void deleteRecursively(File file) {
        if (file == null || !file.exists()) return;
        if (file.isDirectory()) {
            File[] children = file.listFiles();
            if (children != null) for (File child : children) deleteRecursively(child);
        }
        file.delete();
    }
}
