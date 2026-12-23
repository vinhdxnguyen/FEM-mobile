// A drawn picture for the tests: a yellow cup with an orange base, a white lid and a white straw in front of a white wall, on a wooden table.
// White before white has next to no edge, and the cup has four colours, so a search by colour leaves the lid and the straw out.
module.exports = function (createCanvas) {
  const W = 960, H = 1280, c = createCanvas(W, H), g = c.getContext('2d');
  const wall = g.createLinearGradient(0, 0, W, 0); wall.addColorStop(0, '#d9dadd'); wall.addColorStop(1, '#e9eaec'); g.fillStyle = wall; g.fillRect(0, 0, W, H);
  g.fillStyle = '#2b2f36'; g.fillRect(700, 0, 90, 620); g.fillStyle = '#6f7176'; g.fillRect(790, 0, 170, 720);
  const wood = g.createLinearGradient(0, 720, 0, H); wood.addColorStop(0, '#5d3420'); wood.addColorStop(1, '#7a4429'); g.fillStyle = wood; g.fillRect(0, 720, W, H - 720);
  for (let i = 0; i < 40; i++) { g.fillStyle = i % 2 ? 'rgba(40,18,8,.18)' : 'rgba(170,110,70,.14)'; g.fillRect(0, 724 + i * 14, W, 5); }
  const poly = (P, fill) => { g.beginPath(); P.forEach((p, i) => (i ? g.lineTo(p[0], p[1]) : g.moveTo(p[0], p[1]))); g.closePath(); g.fillStyle = fill; g.fill(); };
  const round = (dark, mid, light) => { const q = g.createLinearGradient(350, 0, 662, 0); q.addColorStop(0, dark); q.addColorStop(0.35, light); q.addColorStop(0.7, mid); q.addColorStop(1, dark); return q; };
  const straw = [[488, 306], [530, 306], [530, 440], [488, 440]], lid = [[352, 446], [420, 432], [592, 432], [660, 446], [660, 520], [642, 552], [370, 552], [352, 520]];
  const body = [[354, 546], [658, 546], [656, 800], [622, 880], [622, 900], [392, 900], [392, 880], [356, 800]], base = [[392, 896], [622, 896], [620, 960], [590, 1004], [424, 1004], [394, 960]];
  poly(base, round('#b93d08', '#e2570f', '#f06a1c')); poly(body, round('#a99a10', '#c9b81c', '#dccb2c')); poly(lid, round('#d3d5d8', '#e6e7e9', '#f1f2f3')); poly(straw, '#eff0f2');
  g.fillStyle = 'rgba(120,122,128,.5)'; g.fillRect(488, 306, 1, 126); g.fillRect(529, 306, 1, 126);
  const whole = [[488, 306], [530, 306], [530, 432], [592, 432], [660, 446], [660, 520], [656, 546], [656, 800], [622, 880], [620, 960], [590, 1004], [424, 1004], [394, 960], [392, 880], [356, 800], [354, 546], [352, 520], [352, 446], [420, 432], [488, 432]];
  return { canvas: c, W, H, whole, straw, lid, body, base };
};
