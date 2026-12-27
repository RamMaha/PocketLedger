import { OAuth2Client } from "google-auth-library";

const client = new OAuth2Client();

export type VerifiedGoogleProfile = {
  userId: string;
  email: string;
  name: string;
  picture?: string;
  expMs: number;
};

export async function verifyGoogleIdToken(
  idToken: string,
): Promise<VerifiedGoogleProfile | null> {
  const audience = process.env.GOOGLE_WEB_CLIENT_ID;
  if (!audience) {
    throw new Error("GOOGLE_WEB_CLIENT_ID is required");
  }

  const ticket = await client.verifyIdToken({ idToken, audience });
  const payload = ticket.getPayload();

  if (!payload?.sub || !payload.email || !payload.email_verified) {
    return null;
  }

  return {
    userId: payload.sub,
    email: payload.email,
    name: payload.name ?? payload.email,
    picture: payload.picture,
    expMs: (payload.exp ?? 0) * 1000,
  };
}
