export const HOME_HTML = `<!doctype html>
<html>
<head>
  <title>Bright Smile Dental Clinic - Family Dentists in Berlin</title>
  <meta name="description" content="Family dental clinic in Berlin. Appointments, checkups and cosmetic dentistry.">
  <meta name="viewport" content="width=device-width, initial-scale=1">
</head>
<body>
  <h1>Bright Smile Dental</h1>
  <h2>Book an appointment</h2>
  <img src="/team.jpg">
  <img src="/clinic.jpg" alt="Our clinic">
  <p>Email us at info@brightsmile.example for appointments.</p>
  <p>Call <a href="tel:+4930123456">+49 30 123456</a></p>
  <a href="/contact">Contact</a>
  <a href="/about-us">About us</a>
  <a href="https://www.facebook.com/brightsmile">Facebook</a>
  <form action="/contact" method="post"><input type="email" name="email"></form>
</body>
</html>`;

export const CONTACT_HTML = `<!doctype html>
<html lang="en">
<head><title>Contact - Bright Smile</title><meta name="description" content="Contact page"></head>
<body>
  <h1>Contact us</h1>
  <a href="mailto:hello@brightsmile.example">hello@brightsmile.example</a>
  <a href="mailto:info@brightsmile.example">Email reception</a>
  <p>Open Monday to Friday.</p>
</body>
</html>`;

export const MOCK_CANDIDATES = [
  {
    businessName: 'Bright Smile Dental Clinic',
    website: 'https://brightsmile.example',
    description: 'Family dental clinic in Berlin.',
  },
  {
    businessName: 'City Dental Practice',
    website: 'https://citydental.example',
    description: 'Dental practice in Berlin Mitte.',
  },
];

export function buildFetchStub(pages) {
  return async (url) => {
    const page = pages[url];
    if (!page) return new Response('Not found', { status: 404, headers: { 'content-type': 'text/html' } });
    return new Response(page.body ?? '', {
      status: page.status ?? 200,
      headers: { 'content-type': page.contentType ?? 'text/html; charset=utf-8' },
    });
  };
}
