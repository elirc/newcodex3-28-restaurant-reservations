import twilio from "twilio";

const client = twilio(process.env.TWILIO_ACCOUNT_SID ?? "AC_test", process.env.TWILIO_AUTH_TOKEN ?? "test_token");

export async function sendSms(input: { to: string; body: string }) {
  if (process.env.TWILIO_TEST_MODE !== "false") {
    return { sid: `SM_TEST_${Date.now()}`, to: input.to, body: input.body };
  }
  return client.messages.create({
    from: process.env.TWILIO_FROM_NUMBER,
    to: input.to,
    body: input.body
  });
}
