import { Injectable, NotFoundException } from '@nestjs/common';

type DevelopmentEmail = {
  email: string;
  token: string;
  link: string;
  createdAt: string;
};

const TOKEN_TTL_MS = 24 * 60 * 60 * 1000;
const MAX_MESSAGES = 500;

@Injectable()
export class DevMailboxService {
  private readonly registrations = new Map<string, DevelopmentEmail>();
  private readonly messages = new Map<string, DevelopmentEmail>();

  recordRegistration(email: string, token: string, link: string) {
    if (!this.isEnabled()) return;

    const normalizedEmail = email.trim().toLowerCase();
    this.registrations.delete(normalizedEmail);
    this.registrations.set(normalizedEmail, {
      email: normalizedEmail,
      token,
      link,
      createdAt: new Date().toISOString(),
    });

    this.pruneExpired();
    while (this.registrations.size > MAX_MESSAGES) {
      const oldest = this.registrations.keys().next().value;
      if (!oldest) break;
      this.registrations.delete(oldest);
    }
  }

  recordMessage(emailValue: string, template: string, token: string, link: string) {
    if (!this.isEnabled()) return;
    const email = emailValue.trim().toLowerCase();
    const key = `${email}:${template}`;
    this.messages.delete(key);
    this.messages.set(key, { email, token, link, createdAt: new Date().toISOString() });
    this.pruneExpired();
    while (this.messages.size > MAX_MESSAGES) {
      const oldest = this.messages.keys().next().value;
      if (!oldest) break;
      this.messages.delete(oldest);
    }
  }

  getMessage(toValue: unknown, templateValue: unknown) {
    if (!this.isEnabled()) throw new NotFoundException();
    if (typeof toValue !== 'string' || !toValue.trim() || typeof templateValue !== 'string' || !templateValue.trim()) {
      throw new NotFoundException('No development email found');
    }
    const key = `${toValue.trim().toLowerCase()}:${templateValue.trim()}`;
    this.pruneExpired();
    const message = this.messages.get(key);
    if (!message) throw new NotFoundException('No development email found');
    return { data: { ...message, template: templateValue.trim() } };
  }

  getLatestRegistration(emailValue: unknown) {
    if (!this.isEnabled()) throw new NotFoundException();
    if (typeof emailValue !== 'string' || !emailValue.trim()) {
      throw new NotFoundException('No development registration email found');
    }

    const email = emailValue.trim().toLowerCase();
    this.pruneExpired();
    const message = this.registrations.get(email);
    if (!message) throw new NotFoundException('No development registration email found');
    return { data: message };
  }

  private isEnabled() {
    if (process.env.DEV_MAILBOX !== 'true') return false;
    if (process.env.NODE_ENV !== 'production') return true;

    // Production mailbox access is reserved for an explicitly enabled Postman
    // test deployment. The controller separately requires the matching secret.
    return process.env.POSTMAN_MAILBOX_ENABLED === 'true'
      && (process.env.POSTMAN_MAILBOX_API_KEY?.length ?? 0) >= 32;
  }

  private pruneExpired() {
    const cutoff = Date.now() - TOKEN_TTL_MS;
    for (const [email, message] of this.registrations) {
      if (Date.parse(message.createdAt) < cutoff) this.registrations.delete(email);
    }
    for (const [key, message] of this.messages) {
      if (Date.parse(message.createdAt) < cutoff) this.messages.delete(key);
    }
  }
}
