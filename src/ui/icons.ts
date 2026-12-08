import { pixelArt } from './dom';

const ORANGE = '#f5a623';
const CYAN = '#4fc3d9';
const GREEN = '#8fd14f';
const DARK_GREEN = '#2f7a3a';
const RED = '#f0553a';
const CREAM = '#f2e8c9';
const BROWN = '#6b4a2f';

export const footprintIcon = (): SVGSVGElement =>
  pixelArt(
    [
      '.x.x.x.x.x..',
      '............',
      '.xxxxxxxx...',
      'xxxxxxxxxx..',
      'xxxxxxxxxx..',
      'xxxxxxxxx...',
      '.xxxxxxxx...',
      '..xxxxxxx...',
      '..xxxxxxx...',
      '..xxxxxxx...',
      '..xxxxxxxx..',
      '..xxxxxxxxx.',
      '..xxxxxxxxx.',
      '...xxxxxxx..',
    ],
    6,
    { x: ORANGE },
  );

export const listenIcon = (): SVGSVGElement =>
  pixelArt(['....c....', '....c....', '..c.c....', '..c.c.c..', 'c.c.c.c.c', 'c.c.c.c.c', 'c.c.c.c.c'], 8, { c: CYAN });

export const treeIcon = (): SVGSVGElement =>
  pixelArt(
    ['....g....', '...ggg...', '..ggggg..', '...ggg...', '..ggggg..', '.ggggggg.', '..ggggg..', '.ggggggg.', 'ggggggggg', '....b....', '....b....'],
    6,
    { g: GREEN, d: DARK_GREEN, b: BROWN },
  );

export const compassIcon = (): SVGSVGElement =>
  pixelArt(['..rrrrr..', '.r.....r.', 'r...r...r', 'r..rwr..r', 'r..rwr..r', 'r...w...r', '.r.....r.', '..rrrrr..'], 8, {
    r: RED,
    w: CREAM,
  });

export const micIcon = (): SVGSVGElement =>
  pixelArt(['..www..', '.wwwww.', '.wwwww.', '.wwwww.', 'w.www.w', 'w.www.w', '.wwwww.', '...w...', '..www..'], 6, { w: CREAM });

export const creatureArt = (): SVGSVGElement =>
  pixelArt(
    ['...kkkkk...', '..kkkkkkk..', '..kekkkek..', '..kkkkkkk..', '.kkkkkkkkk.', 'kkkkkkkkkkk', 'kkkkkkkkkkk', 'kk.kkkkk.kk', 'kk.kkkkk.kk', '...kk.kk...', '...kk.kk...', '..kkk.kkk..'],
    14,
    { k: '#0f2a1c', e: ORANGE },
  );

export const playIcon = (): SVGSVGElement =>
  pixelArt(['k.......', 'kkk.....', 'kkkkk...', 'kkkkkkk.', 'kkkkkkk.', 'kkkkk...', 'kkk.....', 'k.......'], 5, { k: '#06100c' });

export const stopIcon = (colour = '#06100c'): SVGSVGElement =>
  pixelArt(['kkkkkk', 'kkkkkk', 'kkkkkk', 'kkkkkk', 'kkkkkk', 'kkkkkk'], 5, { k: colour });

export const arrowIcon = (direction: 'left' | 'right'): SVGSVGElement =>
  pixelArt(
    direction === 'left'
      ? ['...k', '..kk', '.kkk', 'kkkk', '.kkk', '..kk', '...k']
      : ['k...', 'kk..', 'kkk.', 'kkkk', 'kkk.', 'kk..', 'k...'],
    5,
    { k: '#f2e8c9' },
  );

export const dirtIcon = (): SVGSVGElement =>
  pixelArt(['....bbbb....', '..bbbbbbbb..', '.bbbbdbbbbb.', 'bbbbbbbbbbbb', 'bdbbbbbbdbbb'], 6, { b: '#a0693a', d: '#6b4a2f' });

export const grassIcon = (): SVGSVGElement =>
  pixelArt(['..g...g..g..', '..g..gg..g..', '.gg..gg.gg..', '.ggg.ggggg..', 'gggggggggggg'], 6, { g: GREEN });

export const snowIcon = (): SVGSVGElement =>
  pixelArt(['...c...c...', '.c..c.c..c.', '..c.ccc.c..', '....ccc....', 'ccccccccccc', '....ccc....', '..c.ccc.c..', '.c..c.c..c.', '...c...c...'], 5, { c: '#cfe9f5' });

export const waterIcon = (): SVGSVGElement =>
  pixelArt(['...c...', '...c...', '..ccc..', '.ccccc.', 'ccccccc', 'ccwcccc', 'ccccccc', '.ccccc.', '..ccc..'], 5, { c: CYAN, w: '#e8f7fb' });

export const foodIcon = (): SVGSVGElement =>
  pixelArt(['....g...', '...gg...', '.rr.rr..', 'rrrrrrr.', 'rwrrrwr.', 'rrrrrrr.', '.rrrrr..'], 5, { r: RED, g: GREEN, w: '#ffd0c4' });

export const rocksIcon = (): SVGSVGElement =>
  pixelArt(['..ggg....', '.ggggg.gg', 'gggggggggg', 'ggdgggggdg', 'gggggggggg'], 5, { g: '#9aa4a0', d: '#6b7672' });

export const quietIcon = (): SVGSVGElement =>
  pixelArt(['..yyyy..', '.yyy....', 'yyy.....', 'yyy.....', 'yyy.....', '.yyy....', '..yyyy..'], 5, { y: '#f2e8c9' });
