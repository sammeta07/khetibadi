import nodemailer from 'nodemailer';
import { env } from './env.js';

const isConfigured = Boolean(env.smtpHost && env.smtpUser && env.smtpPass);

if (!isConfigured) {
  console.warn('SMTP is not configured; farm invitation emails will not be sent.');
}

const transporter = isConfigured
  ? nodemailer.createTransport({
      host: env.smtpHost,
      port: env.smtpPort,
      secure: env.smtpPort === 465,
      connectionTimeout: 8000,
      greetingTimeout: 8000,
      socketTimeout: 15000,
      auth: {
        user: env.smtpUser,
        pass: env.smtpPass,
      },
    })
  : null;

const escapeHtml = (value) =>
  String(value ?? '').replace(/[&<>"']/g, (character) => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;',
  })[character]);

export async function sendFarmInvitationEmail({
  invitationId,
  inviteeEmail,
  token,
  farmName,
  location,
  ownerName,
  inviterName,
  inviterEmail,
  role,
}) {
  if (!transporter) {
    throw new Error('SMTP is not configured; farm invitation email was not sent.');
  }

  const loginUrl = new URL(`${env.appBaseUrl.replace(/\/+$/, '')}/login`);
  loginUrl.searchParams.set('email', inviteeEmail);
  loginUrl.searchParams.set('inviteToken', token);
  loginUrl.searchParams.set('invitationId', String(invitationId));
  const safeFarmName = escapeHtml(farmName);
  const safeLocation = escapeHtml(location || 'Not specified');
  const safeOwnerName = escapeHtml(ownerName);
  const safeRole = escapeHtml(role);
  const safeLoginUrl = escapeHtml(loginUrl.toString());
  const safeAppDownloadUrl = escapeHtml(env.appDownloadUrl);

  await transporter.sendMail({
    from: {
      name: `${inviterName || ownerName} via KhetiBadi`,
      address: env.smtpUser,
    },
    replyTo: inviterEmail || undefined,
    to: inviteeEmail,
    subject: `You're invited to join ${farmName} on KhetiBadi`,
    text: `${ownerName} invited you to join ${farmName} as a ${role}.\nLocation: ${location || 'Not specified'}\nDownload KhetiBadi Android App: ${env.appDownloadUrl}\nSign in or create an account: ${loginUrl}`,
    html: `
      <div style="font-family:Arial,sans-serif;max-width:560px;margin:0 auto;color:#1d2921">
        <h1 style="color:#24553c">Farm invitation</h1>
        <p>${safeOwnerName} invited you to join <strong>${safeFarmName}</strong> on KhetiBadi.</p>
        <p><strong>Location:</strong> ${safeLocation}<br>
        <strong>Assigned role:</strong> ${safeRole}</p>
        <p style="margin:22px 0 8px">
          <a href="${safeAppDownloadUrl}" style="display:inline-block;padding:13px 22px;background:#24553c;color:#fff;text-decoration:none;border-radius:6px;font-weight:bold">
            Download KhetiBadi Android App
          </a>
        </p>
        <p>Direct download: <a href="${safeAppDownloadUrl}">${safeAppDownloadUrl}</a></p>
        <p style="margin:28px 0">
          <a href="${safeLoginUrl}" style="display:inline-block;padding:13px 22px;background:#24553c;color:#fff;text-decoration:none;border-radius:6px;font-weight:bold">
            Sign in or create account
          </a>
        </p>
        <p>After signing in, accept the invitation from your dashboard.</p>
      </div>
    `,
  });
  return true;
}
