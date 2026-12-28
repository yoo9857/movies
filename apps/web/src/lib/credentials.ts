// Signing in and signing up, shared by the site (a cookie) and the app (a token).
import { prisma, type User } from "@cinepixo/db";
import { hashPassword, verifyPassword } from "@cinepixo/db/password";
import type { LoginInput, RegisterInput } from "@cinepixo/shared";
import { ApiError } from "./api";
import { rateLimit } from "./rate-limit";

/** What a client is told about the member it just signed in. */
export const publicUser = (user: Pick<User, "id" | "email" | "username" | "displayName" | "role">) => ({
  id: user.id,
  email: user.email,
  username: user.username,
  displayName: user.displayName,
  role: user.role,
});

export async function authenticate(input: LoginInput): Promise<User> {
  const email = input.email.toLowerCase();
  rateLimit(`login:email:${email}`, 5, 60_000);
  const user = await prisma.user.findUnique({ where: { email } });

  // Same error for unknown email vs wrong password — no account enumeration
  const invalid = new ApiError(401, "Invalid email or password");
  if (!user) {
    // Burn comparable time so response timing doesn't reveal account existence
    await verifyPassword(input.password, "scrypt$65536$8$1$AAAAAAAAAAAAAAAAAAAAAA==$AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA");
    throw invalid;
  }
  if (!(await verifyPassword(input.password, user.passwordHash))) throw invalid;
  return user;
}

export async function createMember(input: RegisterInput): Promise<User> {
  const email = input.email.toLowerCase();
  const [emailTaken, usernameTaken] = await Promise.all([
    prisma.user.findUnique({ where: { email }, select: { id: true } }),
    prisma.user.findUnique({ where: { username: input.username }, select: { id: true } }),
  ]);
  if (emailTaken) throw new ApiError(409, "An account with this email already exists");
  if (usernameTaken) throw new ApiError(409, "This username is taken");
  return prisma.user.create({
    data: {
      email,
      username: input.username,
      passwordHash: await hashPassword(input.password),
      displayName: input.displayName ?? input.username,
      role: "MEMBER", // role is never client-controlled
    },
  });
}
