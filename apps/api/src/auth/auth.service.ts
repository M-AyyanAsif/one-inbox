import { Injectable, UnauthorizedException } from '@nestjs/common';
import { authUserSchema, type AuthUser } from '@one-inbox/shared';
import bcrypt from 'bcryptjs';
import { eq } from 'drizzle-orm';
import jwt from 'jsonwebtoken';
import { db } from '../db';
import { users } from '../db/schema';
import { JWT_EXPIRES_IN } from './auth.constants';

interface JwtPayload {
  sub: number;
  role: string;
  department: string | null;
}

@Injectable()
export class AuthService {
  private getJwtSecret(): string {
    const secret = process.env.JWT_SECRET;
    if (!secret) {
      throw new Error('JWT_SECRET environment variable is required');
    }
    return secret;
  }

  async login(
    email: string,
    password: string,
  ): Promise<{ token: string; user: AuthUser }> {
    const normalizedEmail = email.trim().toLowerCase();
    const [row] = await db
      .select()
      .from(users)
      .where(eq(users.email, normalizedEmail))
      .limit(1);

    if (!row) {
      throw new UnauthorizedException('Invalid email or password');
    }

    const passwordOk = await bcrypt.compare(password, row.password_hash);
    if (!passwordOk) {
      throw new UnauthorizedException('Invalid email or password');
    }

    const user = authUserSchema.parse({
      id: row.id,
      name: row.name,
      email: row.email,
      department: row.department,
      role: row.role,
    });

    const token = jwt.sign(
      {
        sub: user.id,
        role: user.role,
        department: user.department,
      },
      this.getJwtSecret(),
      { expiresIn: JWT_EXPIRES_IN },
    );

    return { token, user };
  }

  async verifyTokenAndLoadUser(token: string): Promise<AuthUser> {
    let decoded: JwtPayload;
    try {
      const verified = jwt.verify(token, this.getJwtSecret());
      if (
        typeof verified !== 'object' ||
        verified === null ||
        typeof verified.sub !== 'number'
      ) {
        throw new UnauthorizedException('Invalid or expired session');
      }
      decoded = verified as unknown as JwtPayload;
    } catch {
      throw new UnauthorizedException('Invalid or expired session');
    }

    const [row] = await db
      .select({
        id: users.id,
        name: users.name,
        email: users.email,
        department: users.department,
        role: users.role,
      })
      .from(users)
      .where(eq(users.id, decoded.sub))
      .limit(1);

    if (!row) {
      throw new UnauthorizedException('Invalid or expired session');
    }

    return authUserSchema.parse(row);
  }
}
