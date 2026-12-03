// U.S. visa photo requirements (travel.state.gov, "Photos" page for visas).
// Ratios are fractions of the image height.
export const RULES = Object.freeze({
  // Head height, bottom of chin to top of hair: 50–69 % (1 in – 1 3/8 in on a 2 in photo).
  head: Object.freeze({ min: 0.5, max: 0.69 }),
  // Eye height, bottom of photo to eye line: 56–69 % (1 1/8 in – 1 3/8 in).
  eye: Object.freeze({ min: 0.56, max: 0.69 }),
  // Digital image: square, 600–1200 px each side.
  px: Object.freeze({ min: 600, max: 1200 }),
  // File size ≤ 240 kB; read as 240 000 bytes, the stricter reading.
  maxBytes: 240000,
  // Compression ratio ≤ 20:1 against 24-bit RGB.
  maxCompression: 20,
  // Printed photo: 2 × 2 in; 600 px at 300 ppi.
  printInches: 2,
  printDpi: 300,
});
