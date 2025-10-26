(function(){
  function copyFromSelector(sel){
    var el = document.querySelector(sel);
    if(!el) return;
    var text = el.textContent.trim();
    if(!text) return;
    navigator.clipboard.writeText(text).catch(function(){});
  }

  document.addEventListener('click', function(event){
    var target = event.target;
    if(!(target instanceof HTMLElement)) return;
    var selector = target.getAttribute('data-copy');
    if(!selector) return;
    event.preventDefault();
    copyFromSelector(selector);
    target.classList.add('copied');
    window.setTimeout(function(){
      target.classList.remove('copied');
    }, 1200);
  });
})();
