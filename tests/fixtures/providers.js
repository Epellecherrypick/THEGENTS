import nodemailer from 'nodemailer'
import { appendFile } from 'node:fs/promises'

// Loaded only by the isolated integration test process.
nodemailer.createTransport = () => ({
  async sendMail(message) { await appendFile(process.env.TEST_MAIL_CAPTURE, JSON.stringify(message) + String.fromCharCode(10)) },
  close() {},
})

const realFetch = globalThis.fetch
const transactions = new Map()
globalThis.fetch = async (input, options = {}) => {
  const url = String(input)
  if (url === 'https://www.google.com/recaptcha/api/siteverify') {
    return Response.json({ success: options.body.get('response') === 'test-captcha', hostname: 'example.test' })
  }
  if (url === 'https://api.paystack.co/transaction/initialize') {
    const transaction = JSON.parse(options.body)
    transactions.set(transaction.reference, transaction)
    return Response.json({ status: true, data: { authorization_url: `https://checkout.paystack.com/test?reference=${transaction.reference}` } })
  }
  if (url.startsWith('https://api.paystack.co/transaction/verify/')) {
    const transaction = transactions.get(url.split('/').at(-1))
    return Response.json({ status: Boolean(transaction), data: transaction && {
      ...transaction, status: 'success', customer: { email: transaction.email },
    } })
  }
  return realFetch(input, options)
}
