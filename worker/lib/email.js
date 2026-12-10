// =============================================
// CONVOC Worker — Transactional Email Adapter
// Cloudflare Workers cannot open raw SMTP TCP sockets (Nodemailer).
// Uses Resend HTTP API (RESEND_API_KEY) when configured.
// =============================================

function escapeHtml(s) {
  return String(s || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

async function sendResendEmail(env, { to, subject, html, text }) {
  if (!env.RESEND_API_KEY || !to) return false;
  try {
    const res = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${env.RESEND_API_KEY}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        from: env.EMAIL_FROM || 'CONVOC <noreply@convoc.in>',
        to: Array.isArray(to) ? to : [to],
        subject,
        html,
        text,
      }),
    });
    if (!res.ok) {
      const msg = await res.text();
      console.error('Resend email failed:', res.status, msg);
      return false;
    }
    return true;
  } catch (err) {
    console.error('Email dispatch error:', err.message);
    return false;
  }
}

export async function sendOrderConfirmation(env, order, items, recipientEmail) {
  const to = recipientEmail || order.guest_email;
  if (!to) return false;
  const rows = items
    .map(
      i => `<tr>
        <td style="padding:8px;border-bottom:1px solid #2A2826;color:#EDE7D4">${escapeHtml(i.product_name)}</td>
        <td style="padding:8px;border-bottom:1px solid #2A2826;color:#A89880">${escapeHtml(i.color || '—')} / ${escapeHtml(i.size || '—')}</td>
        <td style="padding:8px;border-bottom:1px solid #2A2826;text-align:center;color:#A89880">${i.quantity}</td>
        <td style="padding:8px;border-bottom:1px solid #2A2826;text-align:right;color:#C8903A">₹${Math.round(i.total_price).toLocaleString('en-IN')}</td>
      </tr>`
    )
    .join('');

  return sendResendEmail(env, {
    to,
    subject: `Order Confirmed · ${order.order_number} — CONVOC`,
    html: `<div style="background:#080706;color:#EDE7D4;padding:32px 20px;font-family:Arial,sans-serif">
      <div style="max-width:580px;margin:0 auto;background:#0E0D0C;border:1px solid #2A2826;border-radius:12px;padding:28px">
        <h1 style="font-family:Georgia,serif;font-weight:300;letter-spacing:.2em;text-align:center;margin:0 0 8px">CONVOC</h1>
        <p style="color:#A89880;text-align:center;font-size:13px;margin:0 0 24px">Order ${escapeHtml(order.order_number)} Confirmed</p>
        <table style="width:100%;border-collapse:collapse;margin-bottom:20px">${rows}</table>
        <p style="text-align:right;font-size:18px;color:#C8903A">Total: ₹${Math.round(order.total).toLocaleString('en-IN')}</p>
        <p style="font-size:12px;color:#A89880">Shipping to: ${escapeHtml(order.shipping_name)}, ${escapeHtml(order.shipping_address)}, ${escapeHtml(order.shipping_city)}, ${escapeHtml(order.shipping_state)} ${escapeHtml(order.shipping_pincode)}</p>
      </div>
    </div>`,
  });
}

export async function sendQuoteAck(env, quote) {
  return sendResendEmail(env, {
    to: quote.email,
    subject: `Corporate Quote Request Received (${quote.uuid}) — CONVOC`,
    html: `<div style="background:#080706;color:#EDE7D4;padding:32px 20px;font-family:Arial,sans-serif">
      <div style="max-width:520px;margin:0 auto;background:#0E0D0C;border:1px solid #2A2826;border-radius:12px;padding:28px">
        <h2 style="font-family:Georgia,serif;font-weight:300;margin:0 0 12px">Hi ${escapeHtml(quote.contact_name)},</h2>
        <p style="color:#A89880;line-height:1.7">Thank you for your bulk apparel quote request for <strong>${escapeHtml(quote.company_name)}</strong>. Reference ID: <strong style="color:#C8903A">${escapeHtml(quote.uuid)}</strong>.</p>
      </div>
    </div>`,
  });
}

export async function sendContactAlert(env, msg) {
  if (!env.ADMIN_EMAIL) return false;
  return sendResendEmail(env, {
    to: env.ADMIN_EMAIL,
    subject: `New Contact Enquiry — ${msg.name}`,
    text: `From: ${msg.name} <${msg.email}>\nPhone: ${msg.phone || '—'}\nCompany: ${msg.company || '—'}\nSubject: ${msg.subject}\n\n${msg.message}`,
  });
}
