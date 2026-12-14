'use strict';
const spec=__PROFILE_SPEC__,strings=__PROFILE_STRINGS__;
// The page language picks the messages; the build already filled the markup.
const text=strings[document.documentElement.lang]||strings[spec.default_language];
const say=(key,values={})=>text[key].replace(/\{(\w+)\}/g,(match,name)=>name in values?values[name]:match);
const size=spec.canvas;
const $=id=>document.getElementById(id);
const fileInput=$('file'),picker=fileInput.closest('.upload');
const preview=$('preview'),hexPreview=$('hexPreview'),fullPreview=$('fullPreview'),result=$('result');
const path=new Path2D(spec.mark.path),wordmark=new Path2D(spec.signature.path);
const theme={...spec.theme};
let platform=spec.default_platform,pistaShape=spec.platforms.pista.default_shape;
const color=name=>spec.colors[name],opposite=name=>color(name==='mint'?'green':'mint');
const premium=()=>platform==='pista'&&pistaShape==='hexagon';
// The two circular layouts share their style. Only the Premium frame can be gold.
const themeKey=key=>key==='ring'&&premium()?'premium_ring':key;
const ring=()=>theme[themeKey('ring')];
const app=()=>spec.platforms[platform].label;
// Same width and height as the source. A photo stays a JPEG: as a PNG it weighs
// several times its source (15-25 MB at 12 MP). Only a small PNG source stays a
// PNG. Above the canvas area every browser accepts, scale down with the same
// proportions: the avatar crop is unchanged.
const PNG_PIXELS=4e6,CANVAS_PIXELS=16777216,JPEG_QUALITY=0.95;
// iPhone/iPad: a download lands in Files, not in Photos where Playtomic looks.
// The share sheet offers « Enregistrer l’image ». Android downloads already
// appear in the gallery, so every other device downloads.
const applePhone=/iPhone|iPad|iPod/.test(navigator.userAgent)||(navigator.platform==='MacIntel'&&navigator.maxTouchPoints>1);
const touch=matchMedia('(pointer:coarse)').matches;
// One export canvas, emptied after each encode: phones cap the memory all
// canvases may hold, and a full-size one per style change would reach it.
const output=document.createElement('canvas');
let image=null,sourceType='',generation=0,renderRevision=0,loading=false,preparing=false,exportFile=null,exportTask=null,sharing=false,resultUrl='';
function circle(c,x,y,r){c.beginPath();c.arc(x,y,r,0,Math.PI*2)}
function fillCircle(c,x,y,r,color){c.fillStyle=color;circle(c,x,y,r);c.fill()}
function strokeCircle(c,x,y,r,width,color,alpha=1){c.save();c.strokeStyle=color;c.lineWidth=width;c.globalAlpha=alpha;circle(c,x,y,r);c.stroke();c.restore()}
function hexagonPath(c,x,y,r,corner=0){
    const points=spec.platforms.pista.hex_points.map(([dx,dy])=>[x+dx*r,y+dy*r]);
    if(corner){
        c.moveTo((points[5][0]+points[0][0])/2,(points[5][1]+points[0][1])/2);
        points.forEach(([px,py],i)=>{const next=points[(i+1)%6];c.arcTo(px,py,next[0],next[1],corner)});
    }else points.forEach(([px,py],i)=>{if(i===0)c.moveTo(px,py);else c.lineTo(px,py)});
    c.closePath();
}
function sourceDimensions(){return image?{width:image.naturalWidth,height:image.naturalHeight}:{width:size,height:size}}
function exportPlan(){
    const {width,height}=sourceDimensions(),ratio=Math.min(1,Math.sqrt(CANVAS_PIXELS/(width*height)));
    const w=Math.max(1,Math.floor(width*ratio)),h=Math.max(1,Math.floor(height*ratio));
    return {width:w,height:h,reduced:ratio<1,jpeg:sourceType!=='image/png'||w*h>PNG_PIXELS};
}
function avatarCrop(width,height){
    // Preserve Playtomic's approved upper square. Pista uses a centred square;
    // its screenshot confirms the square guide, not every rectangular import.
    const side=Math.min(width,height),y=spec.platforms[platform].vertical_align==='center'?(height-side)/2:0;
    return {x:(width-side)/2,y,side};
}
function profileGeometry(width,height){
    const crop=avatarCrop(width,height),side=crop.side*spec.platforms[platform].circle_scale;
    return {crop,circle:{x:crop.x+(crop.side-side)/2,y:crop.y+(crop.side-side)/2,side}};
}
function pistaPath(c,crop,inset=0){
    const p=spec.platforms.pista,scale=crop.side/size,x=crop.x+crop.side/2,y=crop.y+crop.side/2;
    const radius=(p.shapes[pistaShape].apothem-inset)*scale;
    if(pistaShape==='circle')circle(c,x,y,radius);
    else{c.beginPath();hexagonPath(c,x,y,radius/p.circle_scale,(p.hex_corner_radius-inset)*scale)}
}
function drawSignature(c,width,height){
    if(!theme.show_signature)return;
    // Pista opens a zoomed view of its centred square. On Playtomic the
    // signature belongs in the bottom right of the complete source rectangle.
    const pista=platform==='pista',crop=avatarCrop(width,height);
    const h=pista?spec.platforms.pista.shapes[pistaShape].signature:spec.signature,card=h.card;
    c.save();c.translate(pista?crop.x:width-crop.side,pista?crop.y:height-crop.side);
    c.scale(crop.side/size,crop.side/size);
    if(theme.signature!==theme.background){
        c.fillStyle=color(theme.signature);c.beginPath();c.roundRect(card.x,card.y,card.width,card.height,card.radius);c.fill();
    }
    c.translate(h.tx,h.ty);c.scale(h.scale,h.scale);
    c.fillStyle=opposite(theme.signature);c.fill(wordmark,'evenodd');c.restore();
}
function drawBadge(c,badges){
    const b=badges[theme.badge_size],m=b.mark;
    // Translate the entire badge so the mark stays upright on either side.
    c.save();
    const dx=spec.photo_circle.cx-b.cx;
    if(theme.badge_position==='right')c.translate(2*dx,0);
    if(theme.badge_position==='center')c.translate(dx,b.center_cy-b.cy);
    // Gold belongs to the hexagon. Keep the full disc attached to its edge.
    const border=ring();
    fillCircle(c,b.cx,b.cy,b.rim_r,color(border==='gold'?theme.badge:border));
    fillCircle(c,b.cx,b.cy,b.r,color(theme.badge));
    c.translate(m.x,m.y);c.scale(m.scale,m.scale);c.fillStyle=opposite(theme.badge);c.fill(path,'evenodd');c.restore();
}
function frame(c){
    const p=spec.photo_circle,r=spec.ring,ringColor=color(theme.ring);
    // The band and badge rim share one colour, without inner outlines.
    strokeCircle(c,p.cx,p.cy,r.r,r.width,ringColor);
    if(theme.show_outline)strokeCircle(c,p.cx,p.cy,r.outer_edge.r,r.outer_edge.width,opposite(theme.ring),r.outer_edge.opacity);
    drawBadge(c,spec.badges);
}
function pistaFrame(c,crop){
    const p=spec.platforms.pista,layout=p.shapes[pistaShape],scale=crop.side/size;
    if(theme.show_outline){
        const edge=spec.ring.outer_edge,width=edge.width*p.circle_scale;
        c.save();pistaPath(c,crop,width/2);c.strokeStyle=opposite(ring());c.lineWidth=width*scale;c.globalAlpha=edge.opacity;c.stroke();c.restore();
    }
    c.save();c.translate(crop.x,crop.y);c.scale(scale,scale);drawBadge(c,layout.badges);c.restore();
}
function render(canvas,withPlaceholder=true){
    const {width,height}=sourceDimensions(),{crop,circle:portrait}=profileGeometry(width,height);
    const c=canvas.getContext('2d');c.setTransform(1,0,0,1,0,0);c.clearRect(0,0,canvas.width,canvas.height);
    c.save();c.scale(canvas.width/width,canvas.height/height);c.imageSmoothingEnabled=true;c.imageSmoothingQuality='high';
    // Scale the portrait around the import square, independently of the frame.
    c.fillStyle=color(theme.background);c.fillRect(0,0,width,height);
    if(platform==='pista'){
        pistaPath(c,crop);c.fillStyle=color(ring());c.fill();
    }
    c.save();
    if(platform==='pista')pistaPath(c,crop,spec.platforms.pista.shapes[pistaShape].band);
    else circle(c,portrait.x+portrait.side/2,portrait.y+portrait.side/2,portrait.side/2);
    c.clip();
    c.fillStyle=spec.colors.green;c.fillRect(0,0,width,height);
    if(platform==='pista'){
        const scale=spec.platforms.pista.shapes[pistaShape].photo_scale;
        c.translate(width*(1-scale)/2,height*(1-scale)/2);c.scale(scale,scale);
    }
    if(image){
        c.drawImage(image,0,0,width,height);
    }else if(withPlaceholder){
        const {gradient,fill,head,body}=spec.placeholder;
        const bg=c.createLinearGradient(0,0,size,size);bg.addColorStop(0,gradient[0]);bg.addColorStop(1,gradient[1]);c.fillStyle=bg;c.fillRect(0,0,size,size);
        fillCircle(c,head.cx,head.cy,head.r,fill);
        c.fillStyle=fill;c.fill(new Path2D(body));
    }
    c.restore();
    drawSignature(c,width,height);
    if(platform==='pista')pistaFrame(c,crop);
    else{c.save();c.translate(portrait.x,portrait.y);c.scale(portrait.side/size,portrait.side/size);frame(c);c.restore()}
    c.restore();
}
// All views sample the exported band. Only Match adds Pista's own outer border.
function sample(c,rect){
    const {width,height}=sourceDimensions(),sx=fullPreview.width/width,sy=fullPreview.height/height;
    c.imageSmoothingEnabled=true;c.imageSmoothingQuality='high';
    c.drawImage(fullPreview,rect.x*sx,rect.y*sy,rect.side*sx,rect.side*sy,0,0,size,size);
}
function avatar(canvas,rect,hexagon,activity=false){
    const c=canvas.getContext('2d');
    c.clearRect(0,0,canvas.width,canvas.height);c.save();c.scale(canvas.width/size,canvas.height/size);
    if(hexagon){
        const p=spec.platforms.pista,hex=p.shapes.hexagon;
        if(!activity){
            c.beginPath();hexagonPath(c,size/2,size/2,387/p.circle_scale,106);c.fillStyle=color('gold');c.fill();
        }
        const edge=activity?hex.activity_apothem:hex.match_apothem;
        c.beginPath();hexagonPath(c,size/2,size/2,edge/p.circle_scale,70);c.clip();
    }
    sample(c,rect);c.restore();
}
function update(){
    picker.classList.toggle('has-photo',Boolean(image));
    const {width,height}=sourceDimensions(),{crop,circle:portrait}=profileGeometry(width,height);
    const ratio=Math.min(1,size/Math.max(width,height));
    fullPreview.width=Math.max(1,Math.round(width*ratio));fullPreview.height=Math.max(1,Math.round(height*ratio));
    render(fullPreview);
    const pista=platform==='pista',hexagon=premium(),mode=pista?`pista_${pistaShape}`:platform;
    const rect=hexagon?crop:portrait;
    avatar(hexagon?hexPreview:preview,rect,hexagon);
    if(pista){
        avatar($('activityPreview'),rect,hexagon,true);
        // Approximate the open profile viewport observed for each Pista shape.
        const canvas=$('profilePreview'),c=canvas.getContext('2d');
        const zoom=hexagon?1.449:1306/size;
        c.save();c.scale(canvas.width/1224,canvas.height/1306);
        c.translate(612,hexagon?640:653);c.scale(zoom,zoom);c.translate(-size/2,-size/2);
        sample(c,crop);c.restore();
    }
    $('avatarSamples').classList.toggle('pista',pista);
    $('profileGroup').hidden=$('activitiesGroup').hidden=$('matchCaption').hidden=!pista;
    $('premiumPreview').hidden=!hexagon;
    $('circlePreviewGroup').hidden=hexagon;$('hexPreviewGroup').hidden=!hexagon;
    $('activityPreview').classList.toggle('round',!hexagon);
    $('pistaShapeOptions').hidden=!pista;
    $('profileTitle').textContent=say(`title_${mode}`);
    $('platformNote').textContent=pista?say(`note_${mode}`):'';
    preview.setAttribute('aria-label',say('circle_alt',{app:app()}));
}
function controls(){$('download').disabled=loading||preparing||sharing||!exportFile}
// The finished file is also shown as an image over the preview canvas, so a
// long press or right click can save it when the button cannot.
function showResult(file){
    if(resultUrl)URL.revokeObjectURL(resultUrl);
    resultUrl=file?URL.createObjectURL(file):'';
    result.hidden=true;$('holdHint').hidden=true;
    if(file){
        const {width,height}=exportPlan();
        $('exportSize').textContent=`${width} × ${height} · ${file.type==='image/jpeg'?'JPEG':'PNG'}`;
        result.src=resultUrl;
    }else{
        $('exportSize').textContent='';
        result.removeAttribute('src');
    }
    $('saveHint').hidden=!(file&&applePhone);
}
result.addEventListener('load',()=>{result.hidden=!resultUrl;$('holdHint').hidden=!(touch&&resultUrl)});
async function prepare(){
    // Built once, as soon as the photo is ready, so the button acts at once:
    // Safari only opens the share sheet directly from the tap.
    const plan=exportPlan(),target=platform==='pista'?`pista-${pistaShape}`:platform,type=plan.jpeg?'image/jpeg':'image/png';
    try{
        output.width=plan.width;output.height=plan.height;render(output,false);
        const blob=await new Promise(resolve=>output.toBlob(resolve,type,JPEG_QUALITY));
        if(!blob)throw Error('Empty export');
        return new File([blob],`${spec.brand.file_prefix}-${target}-${plan.width}x${plan.height}.${plan.jpeg?'jpg':'png'}`,{type});
    }finally{output.width=output.height=0}
}
function readyMessage(){
    const plan=exportPlan();
    return plan.reduced?say('status_reduced',plan):say('status_ready');
}
function syncThemeControls(){
    for(const input of document.querySelectorAll('[data-platform]'))input.checked=platform===input.value;
    for(const input of document.querySelectorAll('[data-shape]'))input.checked=pistaShape===input.value;
    $('ringGold').disabled=$('ringGold').parentElement.hidden=!premium();
    for(const input of document.querySelectorAll('[data-theme]'))input.checked=theme[themeKey(input.dataset.theme)]===input.value;
    $('showSignature').checked=theme.show_signature;$('showOutline').checked=theme.show_outline;
    $('signatureOptions').disabled=!theme.show_signature;
}
function refreshExport(){
    ++renderRevision;exportFile=null;showResult(null);preparing=Boolean(image)&&!loading;controls();
    if(!image||loading)return Promise.resolve();
    $('status').textContent=say('status_style');
    if(exportTask)return exportTask;
    // One full-size canvas at a time. Rapid changes skip intermediate styles;
    // only the newest revision can become the prepared download/share file.
    exportTask=(async()=>{
        while(image&&!loading){
            const revision=renderRevision;
            try{
                const prepared=await prepare();
                if(revision!==renderRevision)continue;
                exportFile=prepared;showResult(prepared);$('status').textContent=readyMessage();break;
            }catch(error){
                if(revision!==renderRevision)continue;
                $('status').textContent=say('status_export_failed');break;
            }
        }
    })().finally(()=>{exportTask=null;preparing=false;controls()});
    return exportTask;
}
function refreshStyle(){syncThemeControls();update();return refreshExport()}
function save(file){
    const url=URL.createObjectURL(file),link=document.createElement('a');
    link.href=url;link.download=file.name;document.body.appendChild(link);link.click();link.remove();
    setTimeout(()=>URL.revokeObjectURL(url),10000);
    $('status').textContent=say('status_downloaded');
}
async function load(file){
    if(!file)return;
    const myGeneration=++generation,url=URL.createObjectURL(file),next=new Image();
    ++renderRevision;loading=true;preparing=false;exportFile=null;showResult(null);controls();$('status').textContent=say('status_loading');
    try{
        next.src=url;await next.decode();
        if(myGeneration!==generation)return;
        if(!next.naturalWidth||!next.naturalHeight)throw Error('Empty image');
        image=next;sourceType=file.type;loading=false;$('fileName').textContent=file.name;update();
        await refreshExport();
    }catch(error){
        if(myGeneration===generation){
            ++renderRevision;image=null;sourceType='';exportFile=null;loading=false;preparing=false;
            controls();fileInput.value='';$('fileName').textContent='';update();
            $('status').textContent=say('status_open_failed');
        }
    }finally{URL.revokeObjectURL(url)}
}
fileInput.addEventListener('change',()=>load(fileInput.files[0]));
picker.addEventListener('dragover',event=>{
    if(!event.dataTransfer.types.includes('Files'))return;
    event.preventDefault();
    event.dataTransfer.dropEffect='copy';
    picker.classList.add('dragging');
});
picker.addEventListener('dragleave',()=>picker.classList.remove('dragging'));
picker.addEventListener('drop',event=>{
    event.preventDefault();
    picker.classList.remove('dragging');
    const file=event.dataTransfer.files[0];
    if(!file)return;
    const selection=new DataTransfer();
    selection.items.add(file);
    fileInput.files=selection.files;
    load(file);
});
for(const input of document.querySelectorAll('[data-platform]'))input.addEventListener('change',()=>{
    if(input.checked){platform=input.value;refreshStyle()}
});
for(const input of document.querySelectorAll('[data-shape]'))input.addEventListener('change',()=>{
    if(input.checked){pistaShape=input.value;refreshStyle()}
});
for(const input of document.querySelectorAll('[data-theme]'))input.addEventListener('change',()=>{
    if(input.checked){theme[themeKey(input.dataset.theme)]=input.value;refreshStyle()}
});
$('showSignature').addEventListener('change',e=>{theme.show_signature=e.target.checked;refreshStyle()});
$('showOutline').addEventListener('change',e=>{theme.show_outline=e.target.checked;refreshStyle()});
$('resetTheme').addEventListener('click',()=>{Object.assign(theme,spec.theme);refreshStyle()});
$('download').addEventListener('click',async()=>{
    if(loading||preparing||sharing||!exportFile)return;
    const file=exportFile,revision=renderRevision;
    if(applePhone&&navigator.canShare&&navigator.canShare({files:[file]})){
        sharing=true;controls();
        try{
            await navigator.share({files:[file]});
            if(revision===renderRevision)$('status').textContent=say('status_shared',{app:app()});return;
        }catch(error){
            // Closing the sheet is not a failure; anything else falls back to a download.
            if(error&&error.name==='AbortError'){if(revision===renderRevision)$('status').textContent=readyMessage();return}
        }finally{sharing=false;controls()}
    }
    if(revision===renderRevision&&!loading&&!preparing)save(file);
});
if(applePhone)$('downloadLabel').textContent=say('save');
syncThemeControls();update();
