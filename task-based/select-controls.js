/* Native selects remain the form's source of truth; this enhancement provides
   predictable tap-to-open/tap-to-close lists, including inside dialogs. */
(() => {
  'use strict';
  const controls=new Map();let active=null,highlight=-1,typed='',typedAt=0;
  function close(){if(!active)return;active.list.hidden=true;active.button.setAttribute('aria-expanded','false');active.button.removeAttribute('aria-activedescendant');active=null;}
  function sync(control){
    const {select,button,text}=control;
    const value=select.selectedOptions[0]?.textContent||'';
    if(text.textContent!==value)text.textContent=value;
    if(button.disabled!==select.disabled)button.disabled=select.disabled;
    if(select.disabled&&active===control)close();
  }
  function highlightOption(control,index){
    const options=[...control.list.children];if(!options.length)return;
    highlight=Math.max(0,Math.min(index,options.length-1));
    options.forEach((option,i)=>option.classList.toggle('highlighted',i===highlight));
    control.button.setAttribute('aria-activedescendant',options[highlight].id);
    options[highlight].scrollIntoView({block:'nearest'});
  }
  function choose(control,index){
    const option=control.select.options[index];if(!option||option.disabled)return;
    control.select.value=option.value;close();sync(control);
    // App change handlers may move focus to the newly added basket row.
    control.select.dispatchEvent(new Event('input',{bubbles:true}));
    control.select.dispatchEvent(new Event('change',{bubbles:true}));
    refresh();
  }
  function open(control){
    if(control.select.disabled)return;close();active=control;typed='';
    control.list.replaceChildren();
    [...control.select.options].forEach((option,index)=>{
      const item=document.createElement('div');item.id=control.list.id+'-'+index;item.className='select-option';item.setAttribute('role','option');item.setAttribute('aria-selected',String(option.selected));item.setAttribute('aria-disabled',String(option.disabled));item.textContent=option.textContent;
      item.addEventListener('pointerdown',event=>event.preventDefault());
      item.addEventListener('click',()=>choose(control,index));control.list.appendChild(item);
    });
    control.list.hidden=false;control.button.setAttribute('aria-expanded','true');
    highlightOption(control,Math.max(0,control.select.selectedIndex));
  }
  function enhance(select){
    if(controls.has(select)||select.multiple||select.size>1)return;
    const wrapper=document.createElement('div');wrapper.className='select-control';select.before(wrapper);wrapper.append(select);
    const button=document.createElement('button'),text=document.createElement('span'),list=document.createElement('div');
    const key=select.id||'select-'+controls.size;list.id=key+'-list';list.className='select-list';list.setAttribute('role','listbox');list.hidden=true;
    button.type='button';button.id=key+'-trigger';button.className='select-trigger';button.setAttribute('role','combobox');button.setAttribute('aria-haspopup','listbox');button.setAttribute('aria-controls',list.id);button.setAttribute('aria-expanded','false');button.append(text);
    const labels=[...select.labels];const ids=labels.map((label,index)=>{if(!label.id)label.id=key+'-label-'+index;label.htmlFor=button.id;return label.id;});
    if(ids.length){button.setAttribute('aria-labelledby',ids.join(' '));list.setAttribute('aria-labelledby',ids.join(' '));}else button.setAttribute('aria-label',select.getAttribute('aria-label')||key);
    if(select.hasAttribute('aria-describedby'))button.setAttribute('aria-describedby',select.getAttribute('aria-describedby'));
    if(select.required)button.setAttribute('aria-required','true');
    select.tabIndex=-1;select.setAttribute('aria-hidden','true');wrapper.append(button,list);
    const control={select,button,text,list,wrapper};controls.set(select,control);sync(control);
    button.addEventListener('click',()=>active===control?close():open(control));
    select.addEventListener('focus',()=>{sync(control);button.focus({preventScroll:true});});
    select.addEventListener('change',()=>sync(control));
    button.addEventListener('keydown',event=>{
      if(event.key==='Tab'){close();return;}
      if(event.key==='Escape'&&active===control){event.preventDefault();event.stopPropagation();close();return;}
      if(['ArrowDown','ArrowUp','Home','End'].includes(event.key)){
        event.preventDefault();const wasOpen=active===control;if(!wasOpen)open(control);
        const delta=event.key==='ArrowDown'?1:-1;
        highlightOption(control,event.key==='Home'?0:event.key==='End'?select.options.length-1:wasOpen?highlight+delta:highlight);return;
      }
      if((event.key==='Enter'||event.key===' ')&&active===control){event.preventDefault();choose(control,highlight);return;}
      if(event.key.length===1&&!event.ctrlKey&&!event.metaKey&&!event.altKey&&event.key!==' '){
        event.preventDefault();if(active!==control)open(control);const now=Date.now();typed=now-typedAt<700?typed+event.key:event.key;typedAt=now;
        const index=[...select.options].findIndex(option=>option.textContent.toLocaleLowerCase().startsWith(typed.toLocaleLowerCase()));if(index>=0)highlightOption(control,index);
      }
    });
  }
  function refresh(){
    document.querySelectorAll('select').forEach(enhance);
    for(const [select,control] of controls){if(!select.isConnected){if(active===control)close();controls.delete(select);}else sync(control);}
  }
  window.refreshSelectControls=refresh;
  window.openSelectControl=select=>{refresh();const control=controls.get(select);if(control){control.button.focus();open(control);}};
  document.addEventListener('pointerdown',event=>{if(active&&!active.wrapper.contains(event.target))close();},true);
  document.addEventListener('focusin',event=>{if(active&&!active.wrapper.contains(event.target))close();});
  document.addEventListener('close',close,true);
  document.addEventListener('reset',()=>queueMicrotask(refresh),true);
  document.addEventListener('click',()=>queueMicrotask(refresh));
  new MutationObserver(refresh).observe(document.body,{childList:true,subtree:true,characterData:true,attributes:true,attributeFilter:['disabled','selected']});
  refresh();
})();
