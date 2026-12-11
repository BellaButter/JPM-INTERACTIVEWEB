import { setupCatchGame } from './catch-game.js?v=1';
import { setupProductExplorer } from './product-explorer.js?v=2';
import { setupFogReveal } from './scratch-reveal.js?v=2';
const demoText = text => window.JPMI18n?.t(text) ?? text;

await setupCatchGame(demoText);

setupFogReveal(demoText);

setupProductExplorer(demoText);
