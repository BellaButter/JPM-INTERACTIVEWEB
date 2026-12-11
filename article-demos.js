// Playable demos inside articles: each [data-article-demo] box loads only its own game module.
// Markup comes from the same generators as the Playground, so the games behave the same.
const t = text => window.JPMI18n?.t(text) ?? text;
const loaders = {
  'catch-game': () => import('./catch-game.js?v=1').then(m => m.setupCatchGame(t)),
  'quiz-game': () => import('./quiz-game.js?v=2').then(m => m.setupQuizGame(t)),
  'lucky-wheel': () => import('./lucky-wheel.js?v=2').then(m => m.setupLuckyWheel(t)),
  'shape-hunt': () => import('./shape-hunt.js?v=1').then(m => m.setupShapeHunt(t))
};
document.querySelectorAll('[data-article-demo]').forEach(box => {
  const load = loaders[box.dataset.articleDemo];
  if (load) load().catch(() => box.querySelector('[role="status"]')?.replaceChildren(t('This demo could not load. Try it on the Playground page.')));
});
