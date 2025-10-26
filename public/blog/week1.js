// Tiny Steps — Blog Week helper
(function(){
  const copyBlocks = document.querySelectorAll("[data-copy]");
  copyBlocks.forEach(btn=>{
    btn.addEventListener("click", ()=>{
      const target = btn.dataset.copy;
      const el = document.querySelector(target);
      if(!el) return;
      navigator.clipboard.writeText(el.textContent.trim()).then(()=>{
        btn.textContent = "Copied!";
        setTimeout(()=>btn.textContent = "Copy", 1200);
      });
    });
  });
})();
