function escapeHtml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#039;");
}

export async function sendBillingEmail(
  email: string,
  title: string,
  message: string,
): Promise<boolean> {
  const apiKey = process.env.RESEND_API_KEY?.trim();
  const from = process.env.BILLING_EMAIL_FROM?.trim();
  const appUrl =
    process.env.NEXT_PUBLIC_APP_URL?.trim().replace(/\/$/, "") ?? "";
  if (!apiKey || !from || !appUrl) return false;

  const href = `${appUrl}/dashboard/billing`;
  const response = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${apiKey}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      from,
      to: [email],
      subject: `${title} · Locate Now billing`,
      text: `${title}\n\n${message}\n\nOpen billing: ${href}`,
      html: `<div style="font-family:Arial,sans-serif;max-width:560px;margin:auto;color:#134e4a"><p style="font-size:12px;font-weight:700;letter-spacing:.08em;text-transform:uppercase;color:#0f766e">Locate Now billing</p><h1>${escapeHtml(title)}</h1><p>${escapeHtml(message)}</p><p><a href="${href}" style="display:inline-block;padding:12px 18px;background:#0369a1;color:white;text-decoration:none;border-radius:8px">Open billing</a></p></div>`,
    }),
  });
  if (!response.ok) {
    throw new Error(`Billing email delivery failed with ${response.status}.`);
  }
  return true;
}
