# OficioMotor Public Quote Function

This Function reuses the former diagnostic Function slot so the free Appwrite plan does not need an additional Function. The authenticated workshop API remains separate and private.

## Public routes

- GET /quote/{64-character-token}
- POST /quote/{64-character-token}/respond
- GET /quote/{64-character-token}/photos/{photoId} — streams one photo only when that photo belongs to the OS identified by the quote token

Only customer-visible quote fields are returned. User account information, workshop team IDs, customer email, storage IDs, private notes, and raw Drive URLs are not returned.

## Runtime

- Node.js 22
- Entrypoint: index.js
- Build command: npm install
- Dependency: node-appwrite 32.6.0

## Function permission and scopes

- Execute role: any
- Ephemeral scopes: rows.read, rows.write

This Function exposes only public quote lookup, one-time response, and image streaming for photos attached to that same quote. It has no customer upload route, workshop CRUD, inventory, team membership, or finance. The main workshop API remains restricted to authenticated Appwrite users.

## Required environment variables

Injected by Appwrite:
- APPWRITE_FUNCTION_API_ENDPOINT
- APPWRITE_FUNCTION_PROJECT_ID

Google OAuth credentials are stored only as secret Function variables. This function never returns a Drive file ID, Drive URL, upload session URI, customer email, user row, or team ID.
