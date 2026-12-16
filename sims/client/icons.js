// Minimal line glyphs share a 24-unit grid throughout the control surface.
const paths={
 grid:'M3 3h18v18H3zM3 9h18M3 15h18M9 3v18m6-18v18',
 plan:'M8 5H5v16h14V5h-3M9 3h6v4H9zM8 12h1m3 0h4m-8 5h1m3 0h4',
 move:'M12 2v20M2 12h20M9 5l3-3 3 3M9 19l3 3 3-3M5 9l-3 3 3 3M19 9l3 3-3 3',
 down:'M6 9l6 6 6-6',up:'M6 15l6-6 6 6',right:'M9 6l6 6-6 6',
 plus:'M5 12h14M12 5v14',minus:'M5 12h14',close:'M5 5l14 14M5 19L19 5',
 check:'M4 12l5 5L20 6',settings:'M3 6h10m4 0h4M3 12h4m4 0h10M3 18h9m4 0h5M13 4v4m-6 2v4m9 2v4',
 play:'M6 4.9Q6 3.5 7.3 4.2l12 7q1.2.8 0 1.6l-12 7Q6 20.5 6 19.1Z',
 pause:'M8 5v14M16 5v14',end:'M5 5h14v14H5z',
 people:'M3 20v-1a5 5 0 015-5h2a5 5 0 015 5v1M9 10a3.5 3.5 0 110-7 3.5 3.5 0 010 7Zm6-6a3.5 3.5 0 010 6m2 4a5 5 0 014 5v1',
 invite:'M3 20v-1a5 5 0 015-5h2a5 5 0 015 5v1M9 10a3.5 3.5 0 110-7 3.5 3.5 0 010 7Zm10-4v6m-3-3h6',
 login:'M13 4h6a1 1 0 011 1v14a1 1 0 01-1 1h-6M3 12h12m-5-5 5 5-5 5',
 help:'M12 22a10 10 0 110-20 10 10 0 010 20Zm-3-13a3 3 0 016 0c0 2-3 2.5-3 4.5M12 17h.01',
 audio:'M3 10v4h4l5 4V6l-5 4H3Zm13-1q3 3 0 6m3-9q6 6 0 12',
 mute:'M3 10v4h4l5 4V6l-5 4H3Zm13-1 6 6m-6 0 6-6',
 undo:'M4 10h10a6 6 0 010 12h-3M4 10l5-5m-5 5 5 5',
 redo:'M20 10H10a6 6 0 000 12h3M20 10l-5-5m5 5-5 5',
 home:'M4 9V4h5m6 0h5v5m0 6v5h-5m-6 0H4v-5M12 16a4 4 0 110-8 4 4 0 010 8Z',
 compass:'M12 2l5.7 18-5.7-4-5.7 4z',
 street:'M14 6a1.8 1.8 0 110-3.6A1.8 1.8 0 0114 6ZM9 21l2-5 1-6m-6 3 1-3 5-2 3 4 4 1m-7 0 4 3 1 5',
 table:'M2 8l10-5 10 5-10 5zM2 12l10 5 10-5M2 16l10 5 10-5',
 road:'M5 3L2 21m17-18 3 18M12 3v3m0 5v3m0 5v2',
 network:'M3 4h6v6H3zm12 10h6v6h-6zM9 7h6q3 0 3 3v4M6 10v4q0 3 3 3h6',
 house:'M3 11l9-8 9 8M5 10v10h5v-6h4v6h5V10',
 city:'M3 21V7h7m0 14V3h9v18m-5-14h1m-1 4h1m-1 4h1M6 11h1m-1 4h1M2 21h20',
 tree:'M12 3l6 8h-3l5 6H4l5-6H6zM12 17v5',
 medic:'M9 3h6v6h6v6h-6v6H9v-6H3V9h6z',
 box:'M12 2 3 7v10l9 5 9-5V7L12 2Zm0 20V12l9-5M3 7l9 5m-4.5-7.5 9 5',
 flag:'M5 22V4c5-5 10 4 15-1v11c-5 5-10-4-15 1',
 water:'M2 7q3 3 5 0t5 0 5 0 5 0M2 12q3 3 5 0t5 0 5 0 5 0M2 17q3 3 5 0t5 0 5 0 5 0',
 hammer:'M3 21l-1-1 11-12 3 3L4 22ZM7 6l4-4 4 2 7 7-4 4-7-8z',
 erase:'M3 14 13 4a1.8 1.8 0 012.5 0L21 9.5a2 2 0 010 2.5l-9 9H8l-5-5a1.5 1.5 0 010-2Zm5-5 8 8m-6 4h11',
 more:'M3 3h7v7H3zm11 0h7v7h-7zM3 14h7v7H3zm11 3.5h7M17.5 14v7',
 wrench:'M21 4l-4 4-2-2 4-4a6 6 0 00-8 7L3 17a2.8 2.8 0 004 4l8-8a6 6 0 006-9Z',
 air:'M2 9l3 5h13q4 0 3-3l-2-3H9l-3 4M7 4h12m-6 0v4m3 0v6m-6 0v4m6-4v4M7 18h12l2-1',
 truck:'M2 5h12v12H9M5 17H2V5M14 9h4l4 5v3h-2m-6 0h2M7 19a2 2 0 110-4 2 2 0 010 4Zm11 0a2 2 0 110-4 2 2 0 010 4Z',
 copy:'M9 8h11v13H9zM5 16H4V3h11v1',
 save:'M4 4h13l3 3v13H4zM8 4v6h7V4M8 20v-6h8v6',
 export:'M12 15V3m-5 7 5 5 5-5M4 15v5h16v-5',
 import:'M12 15V3m-5 5 5-5 5 5M4 15v5h16v-5',
 edit:'M4 16l12-12a2 2 0 013 0l1 1a2 2 0 010 3L8 20l-5 1zM14 6l4 4',
 pin:'M19 10c0 5-7 12-7 12S5 15 5 10a7 7 0 1114 0ZM12 13a3 3 0 110-6 3 3 0 010 6Z',
 time:'M12 22a10 10 0 110-20 10 10 0 010 20ZM12 6v6l4 2'
};
export function icon(key){
  return `<i><svg viewBox="0 0 24 24" aria-hidden="true"><path d="${paths[key]||paths.box}"${key==='play'||key==='end'?' fill="currentColor"':''}/></svg></i>`;
}
export const art={r:'road',h:'house',t:'city',p:'tree',f:'tree',m:'medic',q:'flag',d:'box',k:'box',l:'city','~':'water','.':'table',x:'erase',a:'city',u:'city',j:'truck',y:'grid',c:'house',s:'house',v:'box',o:'grid'};
export const esc=s=>String(s).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;');
export const button=(action,text,glyph='',cls='outline',extra='')=>`<button type="button" class="${cls}" data-do="${action}" ${extra}>${glyph?icon(glyph):''}${text}</button>`;
export const mini=(action,glyph,title,extra='')=>button(action,'',glyph,'icon',`aria-label="${title}" title="${title}" ${extra}`);
