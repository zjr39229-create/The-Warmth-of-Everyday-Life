const expectedBytes = 1369418 * 16;
function validate(buffer) {
  if (buffer.byteLength !== expectedBytes) throw new Error('不是本幕的完整点云');
  return buffer;
}

export async function loadAvenue(progress) {
  const label=document.querySelector('#pickText'), percent=document.querySelector('#pickPct');
  const picker=document.querySelector('#localPick'), fileInput=document.querySelector('#pointFile');
  const chooseFile = reason => new Promise(resolve => {
    label.textContent = reason + '　请选择本目录的 points.bin';
    percent.textContent = '';
    picker.hidden = false;
    fileInput.onchange = async () => {
      const file=fileInput.files[0];
      if (!file) return;
      try {
        if (file.size !== expectedBytes) throw new Error('文件大小不符');
        const buffer=validate(await file.arrayBuffer());
        fileInput.onchange=null;
        picker.hidden=true;
        resolve(buffer);
      } catch(error) {
        label.textContent = error.message + '，请重新选择 points.bin';
        fileInput.value='';
      }
    };
  });
  if (location.protocol === 'file:') return chooseFile('本地试玩');
  const abort=new AbortController();
  let timer;
  const reset=()=>{clearTimeout(timer);timer=setTimeout(()=>abort.abort(),20000);};
  reset();
  try {
    const res=await fetch('./points.bin',{signal:abort.signal});
    if (!res.ok) throw new Error('HTTP '+res.status);
    const reader=res.body.getReader(), buffer=new Uint8Array(expectedBytes);
    let offset=0;
    for(;;){
      const {done,value}=await reader.read();
      if(done)break;
      buffer.set(value,offset);offset+=value.length;
      percent.textContent=Math.floor(100*offset/expectedBytes)+'%';
      progress(Math.min(.99,offset/expectedBytes));reset();
    }
    if(offset!==expectedBytes)throw new Error('点云传输不完整');
    return buffer.buffer;
  } catch(error) {
    abort.abort();
    return chooseFile(error.name==='AbortError'?'下载无响应':error.message);
  } finally {clearTimeout(timer);}
}
