/* Vor dem ersten Zeichnen: Farbmodus setzen. Standard ist hell, dunkel nur nach eigener Wahl. */
(function(){var d=document.documentElement;d.classList.add('js');try{var t=localStorage.getItem('theme');d.setAttribute('data-theme',t==='dark'?'dark':'light');}catch(e){d.setAttribute('data-theme','light');}})();
