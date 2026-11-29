// Layout 001 carries the palette from the user's layout-builder composition.
const material001 = (background, color, image = 'none') => ({
  background, color, image, border: 'transparent', shadow: 'none', filter: 'none', font: '"Segoe UI", Arial, sans-serif',
});
export const LAYOUT_001_THEME = {
  label: '001', '--accent': '#b9de80', '--fg': '#dedede', '--muted': '#a4a4a4',
  '--panel': '#2c2c2c', '--shell': '#282828', prompt: '#d2d2ce', promptText: '#232323',
  viewport: '#161b1a', viewportImage: 'none', shellImage: 'linear-gradient(224deg,#282828,#010101)',
  promptImage: 'none', backdrop: 'linear-gradient(103deg,#383838,#505050)', rail: 'transparent',
  compose: {text:'#dedede',muted:'#a4a4a4',accent:'#b9de80',panel:'#2c2c2c'},
  study: {
    shell: material001('#282828','#dedede','linear-gradient(224deg,#282828,#010101)'),
    viewport: material001('#161b1a','#dedede'),
    prompt: material001('#d2d2ce','#232323'),
    assets: material001('#191919','#b9de80'),
    cards: material001('transparent','#666666'),
    button: material001('#383838','#a4a4a4','linear-gradient(#383838,#383838)'),
    active: material001('#4f4f4f','#b9de80'),
    generate: material001('#313131','#b9de80'),
    rail: material001('transparent','#a4a4a4'),
    headline: material001('transparent','#dedede'),
  },
};
