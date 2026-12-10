// =============================================
// CONVOC — Email Utility
// utils/email.js
// =============================================

const nodemailer = require('nodemailer');

let transporter = null;

function getTransporter() {
  if (transporter) return transporter;
  transporter = nodemailer.createTransport({
    host:   process.env.EMAIL_HOST   || 'smtp.gmail.com',
    port:   parseInt(process.env.EMAIL_PORT || '587'),
    secure: process.env.EMAIL_SECURE === 'true',
    auth: {
      user: process.env.EMAIL_USER,
      pass: process.env.EMAIL_PASS,
    },
  });
  return transporter;
}

// ── ORDER CONFIRMATION ──────────────────────────
async function sendOrderConfirmation(order, items) {
  if (!process.env.EMAIL_USER) return;
  try {
    const itemsHTML = items.map(i =>
      `<tr>
        <td style="padding:8px;border-bottom:1px solid #2A2826;color:#EDE7D4">${i.product_name}</td>
        <td style="padding:8px;border-bottom:1px solid #2A2826;color:#A89880">${i.color || '—'} / ${i.size || '—'}</td>
        <td style="padding:8px;border-bottom:1px solid #2A2826;text-align:center;color:#A89880">${i.quantity}</td>
        <td style="padding:8px;border-bottom:1px solid #2A2826;text-align:right;color:#C8903A;font-size:16px">₹${Math.round(i.total_price).toLocaleString('en-IN')}</td>
      </tr>`
    ).join('');

    await getTransporter().sendMail({
      from: process.env.EMAIL_FROM || 'CONVOC <noreply@convoc.in>',
      to: order.guest_email || '',
      subject: `Order Confirmed! ${order.order_number} — CONVOC`,
      html: `
<!DOCTYPE html>
<html>
<head><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head>
<body style="margin:0;padding:0;background:#080706;font-family:'DM Sans',Arial,sans-serif">
<div style="max-width:580px;margin:0 auto;padding:32px 20px">
  <div style="text-align:center;margin-bottom:28px">
    <h1 style="font-family:Georgia,serif;font-size:32px;font-weight:300;letter-spacing:.2em;color:#EDE7D4;margin:0">CONVOC</h1>
    <p style="font-size:11px;letter-spacing:.25em;color:#5A5248;text-transform:uppercase;margin:6px 0 0">Premium Corporate Apparel</p>
  </div>

  <div style="background:#0E0D0C;border:1px solid #2A2826;border-radius:12px;padding:28px;margin-bottom:20px">
    <div style="text-align:center;margin-bottom:24px">
      <div style="font-size:36px;margin-bottom:8px">✅</div>
      <h2 style="font-family:Georgia,serif;font-size:24px;font-weight:300;color:#EDE7D4;margin:0">Order Confirmed!</h2>
      <p style="color:#A89880;font-size:13px;margin:8px 0 0">Thank you for your order. We're on it!</p>
    </div>

    <div style="background:#161514;border:1px solid #2A2826;border-radius:8px;padding:16px;margin-bottom:20px">
      <table style="width:100%;border-collapse:collapse">
        <tr>
          <td style="font-size:11px;letter-spacing:.15em;text-transform:uppercase;color:#5A5248;padding:4px 0">Order Number</td>
          <td style="text-align:right;color:#C8903A;font-size:13px;font-weight:600;padding:4px 0">${order.order_number}</td>
        </tr>
        <tr>
          <td style="font-size:11px;letter-spacing:.15em;text-transform:uppercase;color:#5A5248;padding:4px 0">Date</td>
          <td style="text-align:right;color:#A89880;font-size:13px;padding:4px 0">${new Date(order.created_at).toLocaleDateString('en-IN')}</td>
        </tr>
        <tr>
          <td style="font-size:11px;letter-spacing:.15em;text-transform:uppercase;color:#5A5248;padding:4px 0">Delivery</td>
          <td style="text-align:right;color:#A89880;font-size:13px;padding:4px 0">${order.is_express ? '48 Hours Express' : '7–10 Working Days'}</td>
        </tr>
      </table>
    </div>

    <table style="width:100%;border-collapse:collapse;margin-bottom:16px">
      <thead>
        <tr style="border-bottom:1px solid #2A2826">
          <th style="text-align:left;padding:8px;font-size:10px;letter-spacing:.15em;text-transform:uppercase;color:#5A5248;font-weight:400">Product</th>
          <th style="text-align:left;padding:8px;font-size:10px;letter-spacing:.15em;text-transform:uppercase;color:#5A5248;font-weight:400">Variant</th>
          <th style="text-align:center;padding:8px;font-size:10px;letter-spacing:.15em;text-transform:uppercase;color:#5A5248;font-weight:400">Qty</th>
          <th style="text-align:right;padding:8px;font-size:10px;letter-spacing:.15em;text-transform:uppercase;color:#5A5248;font-weight:400">Total</th>
        </tr>
      </thead>
      <tbody>${itemsHTML}</tbody>
    </table>

    <div style="border-top:1px solid #2A2826;padding-top:12px">
      <table style="width:100%;border-collapse:collapse">
        <tr><td style="font-size:12px;color:#A89880;padding:3px 0">Subtotal</td><td style="text-align:right;font-size:12px;color:#A89880">₹${Math.round(order.subtotal).toLocaleString('en-IN')}</td></tr>
        ${order.discount > 0 ? `<tr><td style="font-size:12px;color:#2A8050;padding:3px 0">Discount</td><td style="text-align:right;font-size:12px;color:#2A8050">−₹${Math.round(order.discount).toLocaleString('en-IN')}</td></tr>` : ''}
        <tr><td style="font-size:12px;color:#A89880;padding:3px 0">Shipping</td><td style="text-align:right;font-size:12px;color:${order.shipping_charge === 0 ? '#2A8050' : '#A89880'}">${order.shipping_charge === 0 ? 'FREE' : '₹' + order.shipping_charge}</td></tr>
        <tr><td style="font-size:12px;color:#A89880;padding:3px 0">GST (${order.gst_percent}%)</td><td style="text-align:right;font-size:12px;color:#A89880">₹${Math.round(order.gst_amount).toLocaleString('en-IN')}</td></tr>
        <tr style="border-top:1px solid #2A2826"><td style="font-size:14px;font-weight:600;color:#EDE7D4;padding:8px 0 0">Total</td><td style="text-align:right;font-family:Georgia,serif;font-size:24px;color:#C8903A;padding:8px 0 0">₹${Math.round(order.total).toLocaleString('en-IN')}</td></tr>
      </table>
    </div>
  </div>

  <div style="background:#0E0D0C;border:1px solid #2A2826;border-radius:12px;padding:20px;margin-bottom:20px">
    <h3 style="font-family:Georgia,serif;font-size:18px;font-weight:300;color:#EDE7D4;margin:0 0 12px">Shipping To</h3>
    <p style="color:#A89880;font-size:13px;line-height:1.7;margin:0">
      <strong style="color:#EDE7D4">${order.shipping_name}</strong><br>
      ${order.shipping_address}<br>
      ${order.shipping_city}, ${order.shipping_state} ${order.shipping_pincode}
    </p>
  </div>

  <div style="text-align:center;padding:20px 0">
    <p style="font-size:12px;color:#5A5248;line-height:1.7">Questions? Reply to this email or WhatsApp us at <strong style="color:#A89880">+91 98765 43210</strong></p>
    <p style="font-size:11px;color:#5A5248;margin-top:12px">© 2024 CONVOC Clothing Pvt. Ltd. · GST: 33AAACC1234A1Z5 · Tiruppur, Tamil Nadu</p>
  </div>
</div>
</body>
</html>`,
    });
    console.log(`📧 Order confirmation sent for ${order.order_number}`);
  } catch (err) {
    console.error('Email send failed:', err.message);
  }
}

// ── QUOTE ACKNOWLEDGEMENT ───────────────────────
async function sendQuoteAck(quote) {
  if (!process.env.EMAIL_USER) return;
  try {
    await getTransporter().sendMail({
      from: process.env.EMAIL_FROM || 'CONVOC <noreply@convoc.in>',
      to: quote.email,
      subject: `Quote Request Received — CONVOC Corporate`,
      html: `
<body style="margin:0;padding:32px 20px;background:#080706;font-family:Arial,sans-serif">
<div style="max-width:500px;margin:0 auto">
  <h1 style="font-family:Georgia,serif;font-size:28px;font-weight:300;letter-spacing:.2em;color:#EDE7D4;text-align:center">CONVOC</h1>
  <div style="background:#0E0D0C;border:1px solid #2A2826;border-radius:12px;padding:28px;margin-top:20px">
    <h2 style="font-family:Georgia,serif;font-size:22px;font-weight:300;color:#EDE7D4">Hi ${quote.contact_name},</h2>
    <p style="color:#A89880;line-height:1.7">Thank you for your corporate quote request! We've received your enquiry for <strong style="color:#EDE7D4">${quote.company_name}</strong>.</p>
    <p style="color:#A89880;line-height:1.7">Our corporate team will contact you within <strong style="color:#C8903A">2 hours</strong> with a detailed quote.</p>
    <div style="background:#161514;border:1px solid #2A2826;border-radius:8px;padding:14px;margin:20px 0">
      <p style="font-size:10px;letter-spacing:.2em;text-transform:uppercase;color:#5A5248;margin:0 0 6px">Your Reference</p>
      <p style="font-family:Georgia,serif;font-size:20px;color:#C8903A;margin:0;letter-spacing:.1em">${quote.uuid}</p>
    </div>
    <p style="color:#5A5248;font-size:12px">Need immediate assistance? Call us at <strong style="color:#A89880">+91 98765 43210</strong></p>
  </div>
</div>
</body>`,
    });
  } catch (err) {
    console.error('Quote email failed:', err.message);
  }
}

// ── NEW CONTACT MESSAGE ALERT (to admin) ────────
async function sendContactAlert(msg) {
  if (!process.env.EMAIL_USER || !process.env.ADMIN_EMAIL) return;
  try {
    await getTransporter().sendMail({
      from: process.env.EMAIL_FROM || 'CONVOC <noreply@convoc.in>',
      to: process.env.ADMIN_EMAIL,
      subject: `📬 New Contact Message — ${msg.name}`,
      text: `From: ${msg.name} <${msg.email}>\nPhone: ${msg.phone || '—'}\nCompany: ${msg.company || '—'}\nSubject: ${msg.subject}\n\n${msg.message}`,
    });
  } catch (err) {
    console.error('Contact alert email failed:', err.message);
  }
}

module.exports = { sendOrderConfirmation, sendQuoteAck, sendContactAlert };
