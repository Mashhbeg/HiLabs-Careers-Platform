export type EmailMessage = {
  to: string;
  subject: string;
  text: string;
  html?: string;
  category?: 'SECURITY' | 'NOTIFICATION';
  idempotencyKey?: string;
};

export interface EmailProvider {
  send(message: EmailMessage): Promise<string | void>;
}

export const EMAIL_PROVIDER = Symbol('EMAIL_PROVIDER');
