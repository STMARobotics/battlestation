// Runs before either hosting adapter draws the app. No account data is stored here.
(()=>{let value='light';try{if(localStorage.getItem('battlestation-theme')==='dark')value='dark';}catch{}document.documentElement.dataset.theme=value;})();
