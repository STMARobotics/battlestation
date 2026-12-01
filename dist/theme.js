export function initTheme(){
 const key='battlestation-theme';
 function refresh(){const dark=document.documentElement.dataset.theme==='dark';for(const button of document.querySelectorAll('[data-theme-toggle]')){button.textContent=dark?'Light mode':'Dark mode';button.setAttribute('aria-pressed',String(dark));button.title=dark?'Switch to light mode':'Switch to dark mode';}}
 function toggle(){const value=document.documentElement.dataset.theme==='dark'?'light':'dark';document.documentElement.dataset.theme=value;try{localStorage.setItem(key,value);}catch{}refresh();}
 const header=document.querySelector('.header-buttons'),account=document.querySelector('.header-account-actions'),shop=document.querySelector('.shop-buttons');
 for(const [container,before] of [[header,account],[shop,document.querySelector('#exit-shop')]]){if(!container)continue;const button=document.createElement('button');button.type='button';button.className='secondary theme-toggle';button.dataset.themeToggle='';button.onclick=toggle;container.insertBefore(button,before||null);}
 refresh();window.addEventListener('storage',e=>{if(e.key===key){document.documentElement.dataset.theme=e.newValue==='dark'?'dark':'light';refresh();}});
}
