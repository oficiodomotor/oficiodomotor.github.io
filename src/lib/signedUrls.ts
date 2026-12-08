export type SignedUrlEntry = {
  path: string
  signedUrl: string | null
  error: unknown | null
}

export async function createSignedUrls(
  paths: string[],
  createOne: (path: string) => Promise<{
    data: { signedUrl?: string | null } | null
    error: unknown | null
  }>,
): Promise<{ data: SignedUrlEntry[]; error: unknown | null }> {
  const data = await Promise.all(paths.map(async (path) => {
    try {
      const result = await createOne(path)
      return {
        path,
        signedUrl: result.data?.signedUrl ?? null,
        error: result.error ?? null,
      }
    } catch (error) {
      return { path, signedUrl: null, error }
    }
  }))

  return {
    data,
    error: data.find((entry) => entry.error !== null)?.error ?? null,
  }
}
