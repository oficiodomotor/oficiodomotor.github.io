# OficioMotor Public Function

This Function reuses the former diagnostic Function slot so the Appwrite Free plan does not need an additional Function. The authenticated workshop API remains separate and private.

## Routes

Public quote routes:
- GET /quote/{64-character-token}
- POST /quote/{64-character-token}/respond
- GET /quote/{64-character-token}/photos/{photoId}

Email authentication routes:
- POST /auth/email/verification/request — requires an Appwrite user JWT
- POST /auth/email/verification/confirm — consumes a single-use verification token
- POST /auth/email/recovery/request — returns a generic response for known and unknown addresses
- POST /auth/email/recovery/complete — consumes a single-use recovery token and changes the Appwrite password

The email flow stores only SHA-256 token hashes in the private auth_mail_tokens table. Verification links expire after 24 hours; recovery links expire after one hour. Tokens are single-use and resend requests are rate limited.

## Runtime

- Node.js 22
- Entrypoint: index.js
- Build command: npm install
- Dependencies: node-appwrite 32.6.0, nodemailer 10.6.4

## Function permissions

- Execute role: any
- Ephemeral scopes: rows.read, rows.write, users.read, users.write

The function API key is ephemeral and is used only inside the function. The frontend never receives an Appwrite API key or Gmail credential.

## Required environment variables

Injected by Appwrite:
- APPWRITE_FUNCTION_API_ENDPOINT
- APPWRITE_FUNCTION_PROJECT_ID

Configured as Function variables:
- GMAIL_USER — sender address configured as a Function variable
- GMAIL_APP_PASSWORD — secret variable; never commit or expose its value

The function sends branded Portuguese confirmation and recovery messages through smtp.gmail.com over TLS. It never exposes user IDs, token hashes, Gmail credentials, or private Appwrite rows in public responses.
