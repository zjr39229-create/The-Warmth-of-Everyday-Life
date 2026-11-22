(()=>{var jm=Object.defineProperty;var _s=(i,t)=>()=>(i&&(t=i(i=0)),t);var Qm=(i,t)=>{for(var e in t)jm(i,e,{get:t[e],enumerable:!0})};var Zr,Bl,Rt,n0,qe,In,ve,Vn,Gd,Sn,Ce,Ye,hn,je,qs=_s(()=>{Zr=new URLSearchParams(location.search),Bl=(i,t=null)=>Zr.has(i)?Zr.get(i):t,Rt=(i,t)=>{let e=Zr.get(i);return e===null||e===""||Number.isNaN(+e)?t:+e},n0=new Set(["0","false","off","no"]),qe=(i,t)=>Zr.has(i)?!n0.has(String(Zr.get(i)).toLowerCase()):t,In={pos:[-.612,-.026,2.793],yaw:176.9,pitch:.9},ve={forward:Rt("cam",Rt("forward",2)),sidewalk:Rt("sidewalk",.32),eyeH:Rt("eyeh",0),yawOffset:Rt("dyaw",14),pitch:Rt("pitch",.9),entryPitch:Rt("entryPitch",-15),fov:Rt("fov",37),parallaxYaw:Rt("parYaw",1.4),parallaxPitch:Rt("parPitch",1)},Vn={dist:Rt("phoneDist",.3),low:Rt("phoneLow",-.02),tilt:Rt("phoneTilt",.14),style:Bl("phoneStyle","shaded"),dim:Rt("phoneDim",1),density:Rt("phoneDensity",1),rimSize:Rt("rimSize",1),rimGain:Rt("rimGain",1)},Gd={grade:qe("photoGrade",!0)},Sn={grade:Bl("grade","pale"),exposure:Rt("exposure",1.045),lift:Rt("lift",.009),warmWhite:[.95,.925,.9],contrast:Rt("contrast",.965),wb:qe("wb",!0),green:qe("green",!1),wbGain:[1.02,1,.97],shoulder:Rt("shoulder",.815),saturation:Rt("sat",.92),warmTint:[.022,.008,-.006],curve:Rt("curve",.195),grain:Rt("grain",.02),vignette:Rt("vig",.28),nearContrast:Rt("nearContrast",.135),nearSat:Rt("nearSat",.1),fogOn:qe("fog",!0),fogDist:Rt("fogDist",32),fogMax:Rt("fogMax",.38),fogColor:[.68,.635,.558],raysOn:qe("rays",!0),rayAmount:Rt("rayAmt",.87)},Ce={scale:Rt("scale",1),dprMax:Math.min(window.devicePixelRatio||1,Rt("dprMax",1.5)),dofOn:qe("dof",!0),dofStrength:Rt("dofStrength",.0125),dofStrengthFar:Rt("dofStrengthFar",.002),dofMaxCoc:Rt("dofMaxCoc",.03),dofScale:Rt("dofScale",1),postOn:qe("post",!0),sceneOn:qe("scene",!0),phoneOn:qe("phone",!0),screenOn:qe("screen",!0),bloomOn:qe("bloom",!0),bloomStrength:Rt("bloomStrength",.24),bloomThreshold:Rt("bloomThr",.84),focusEntry:Rt("focusEntry",Vn.dist),focusStreet:Rt("focusStreet",8.5)},Ye={enter:Rt("timeEnter",.9),msg2:Rt("timeMsg2",2.4),input:Rt("timeInput",3),replyDelay:Rt("timeReplyDelay",1.45),tapDelay:Rt("timeTapDelay",1.75),raiseDur:Rt("timeRaise",2),orbDelay:Rt("timeOrb",.35),orbDur:Rt("timeOrbDur",2.6),titleDelay:Rt("timeTitle",.55),orbHideAt:Rt("timeOrbHide",.4),endDelay:Rt("timeEnd",9),freeze:qe("freeze",!1),speed:Rt("speed",1)},hn={hud:qe("hud",!1),autoplay:qe("autoplay",!1)||qe("shot",!1),shot:Bl("shot",null),flatBg:qe("flatbg",!1),t:Rt("t",NaN),bench:qe("bench",!1),preloadParam:qe("preload",!1),shellPortrait:null},je={linear:i=>i,outCubic:i=>1-Math.pow(1-i,3),inCubic:i=>i*i*i,inOutCubic:i=>i<.5?4*i*i*i:1-Math.pow(-2*i+2,3)/2,outQuart:i=>1-Math.pow(1-i,4),outExpo:i=>i>=1?1:1-Math.pow(2,-10*i),inOutSine:i=>-(Math.cos(Math.PI*i)-1)/2,smooth:i=>i*i*(3-2*i),outBack:i=>1+2.2*Math.pow(i-1,3)+1.2*Math.pow(i-1,2)}});function sg(i){for(let t=i.length-1;t>=0;--t)if(i[t]>=65535)return!0;return!1}function rg(i){return ArrayBuffer.isView(i)&&!(i instanceof DataView)}function _r(i){return document.createElementNS("http://www.w3.org/1999/xhtml",i)}function Ip(){let i=_r("canvas");return i.style.display="block",i}function mo(...i){let t="THREE."+i.shift();yr?yr("log",t,...i):console.log(t,...i)}function Lp(i){let t=i[0];if(typeof t=="string"&&t.startsWith("TSL:")){let e=i[1];e&&e.isStackTrace?i[0]+=" "+e.getLocation():i[1]='Stack trace not available. Enable "THREE.Node.captureStackTrace" to capture stack traces.'}return i}function Pt(...i){i=Lp(i);let t="THREE."+i.shift();if(yr)yr("warn",t,...i);else{let e=i[0];e&&e.isStackTrace?console.warn(e.getError(t)):console.warn(t,...i)}}function Ot(...i){i=Lp(i);let t="THREE."+i.shift();if(yr)yr("error",t,...i);else{let e=i[0];e&&e.isStackTrace?console.error(e.getError(t)):console.error(t,...i)}}function Es(...i){let t=i.join(" ");t in df||(df[t]=!0,Pt(...i))}function Dp(i,t,e){return new Promise(function(n,s){function r(){switch(i.clientWaitSync(t,i.SYNC_FLUSH_COMMANDS_BIT,0)){case i.WAIT_FAILED:s();break;case i.TIMEOUT_EXPIRED:setTimeout(r,e);break;default:n()}}setTimeout(r,e)})}function yi(){let i=Math.random()*4294967295|0,t=Math.random()*4294967295|0,e=Math.random()*4294967295|0,n=Math.random()*4294967295|0;return(rn[i&255]+rn[i>>8&255]+rn[i>>16&255]+rn[i>>24&255]+"-"+rn[t&255]+rn[t>>8&255]+"-"+rn[t>>16&15|64]+rn[t>>24&255]+"-"+rn[e&63|128]+rn[e>>8&255]+"-"+rn[e>>16&255]+rn[e>>24&255]+rn[n&255]+rn[n>>8&255]+rn[n>>16&255]+rn[n>>24&255]).toLowerCase()}function Jt(i,t,e){return Math.max(t,Math.min(e,i))}function pu(i,t){return(i%t+t)%t}function og(i,t,e,n,s){return n+(i-t)*(s-n)/(e-t)}function ag(i,t,e){return i!==t?(e-i)/(t-i):0}function fo(i,t,e){return(1-e)*i+e*t}function cg(i,t,e,n){return fo(i,t,1-Math.exp(-e*n))}function lg(i,t=1){return t-Math.abs(pu(i,t*2)-t)}function hg(i,t,e){return i<=t?0:i>=e?1:(i=(i-t)/(e-t),i*i*(3-2*i))}function ug(i,t,e){return i<=t?0:i>=e?1:(i=(i-t)/(e-t),i*i*i*(i*(i*6-15)+10))}function dg(i,t){return i+Math.floor(Math.random()*(t-i+1))}function fg(i,t){return i+Math.random()*(t-i)}function pg(i){return i*(.5-Math.random())}function mg(i){i!==void 0&&(ff=i);let t=ff+=1831565813;return t=Math.imul(t^t>>>15,t|1),t^=t+Math.imul(t^t>>>7,t|61),((t^t>>>14)>>>0)/4294967296}function gg(i){return i*uo}function xg(i){return i*Cs}function _g(i){return i>0&&Number.isInteger(i)&&2**Math.round(Math.log2(i))===i}function yg(i){return Math.pow(2,Math.ceil(Math.log(i)/Math.LN2))}function mu(i){return Math.pow(2,Math.floor(Math.log(i)/Math.LN2))}function vg(i,t,e,n,s){let r=Math.cos,o=Math.sin,a=r(e/2),c=o(e/2),l=r((t+n)/2),h=o((t+n)/2),d=r((t-n)/2),u=o((t-n)/2),f=r((n-t)/2),m=o((n-t)/2);switch(s){case"XYX":i.set(a*h,c*d,c*u,a*l);break;case"YZY":i.set(c*u,a*h,c*d,a*l);break;case"ZXZ":i.set(c*d,c*u,a*h,a*l);break;case"XZX":i.set(a*h,c*m,c*f,a*l);break;case"YXY":i.set(c*f,a*h,c*m,a*l);break;case"ZYZ":i.set(c*m,c*f,a*h,a*l);break;default:Pt("MathUtils: .setQuaternionFromProperEuler() encountered an unknown order: "+s)}}function pl(i){switch(i.constructor){case Uint32Array:return 4294967295;case Uint16Array:return 65535;case Uint8Array:case Uint8ClampedArray:return 255;case Int32Array:return 2147483647;case Int16Array:return 32767;case Int8Array:return 127;default:return}}function gu(i,t){if(t.constructor===Float32Array)return i;let e=pl(t);if(e===void 0)throw new Error("THREE.MathUtils: Invalid component type.");return Math.max(i/e,-1)}function xu(i,t){if(t.constructor===Float32Array)return i;let e=pl(t);if(e===void 0)throw new Error("THREE.MathUtils: Invalid component type.");return Math.round(i*e)}function Mg(){let i={enabled:!0,workingColorSpace:gn,spaces:{},convert:function(s,r,o){return this.enabled===!1||r===o||!r||!o||(this.spaces[r].transfer===oe&&(s.r=Li(s.r),s.g=Li(s.g),s.b=Li(s.b)),this.spaces[r].primaries!==this.spaces[o].primaries&&(s.applyMatrix3(this.spaces[r].toXYZ),s.applyMatrix3(this.spaces[o].fromXYZ)),this.spaces[o].transfer===oe&&(s.r=pr(s.r),s.g=pr(s.g),s.b=pr(s.b))),s},workingToColorSpace:function(s,r){return this.convert(s,this.workingColorSpace,r)},colorSpaceToWorking:function(s,r){return this.convert(s,r,this.workingColorSpace)},getPrimaries:function(s){return this.spaces[s].primaries},getTransfer:function(s){return s===Vi?po:this.spaces[s].transfer},getToneMappingMode:function(s){return this.spaces[s].outputColorSpaceConfig.toneMappingMode||"standard"},getLuminanceCoefficients:function(s,r=this.workingColorSpace){return s.fromArray(this.spaces[r].luminanceCoefficients)},define:function(s){Object.assign(this.spaces,s)},_getMatrix:function(s,r,o){return s.copy(this.spaces[o].fromXYZ).multiply(this.spaces[r].toXYZ)},_getDrawingBufferColorSpace:function(s){return this.spaces[s].outputColorSpaceConfig.drawingBufferColorSpace},_getUnpackColorSpace:function(s=this.workingColorSpace){return this.spaces[s].workingColorSpaceConfig.unpackColorSpace}},t=[.64,.33,.3,.6,.15,.06],e=[.2126,.7152,.0722],n=[.3127,.329];return i.define({[gn]:{primaries:t,whitePoint:n,transfer:po,toXYZ:mf,fromXYZ:gf,luminanceCoefficients:e,workingColorSpaceConfig:{unpackColorSpace:Pe},outputColorSpaceConfig:{drawingBufferColorSpace:Pe}},[Pe]:{primaries:t,whitePoint:n,transfer:oe,toXYZ:mf,fromXYZ:gf,luminanceCoefficients:e,outputColorSpaceConfig:{drawingBufferColorSpace:Pe}}}),i}function Li(i){return i<.04045?i*.0773993808:Math.pow(i*.9478672986+.0521327014,2.4)}function pr(i){return i<.0031308?i*12.92:1.055*Math.pow(i,.41666)-.055}function ch(i){return typeof HTMLImageElement<"u"&&i instanceof HTMLImageElement||typeof HTMLCanvasElement<"u"&&i instanceof HTMLCanvasElement||typeof ImageBitmap<"u"&&i instanceof ImageBitmap?hc.getDataURL(i):i.data?{data:Array.from(i.data),width:i.width,height:i.height,type:i.data.constructor.name}:(Pt("Texture: Unable to serialize Texture."),{})}function uh(i,t,e){return e<0&&(e+=1),e>1&&(e-=1),e<1/6?i+(t-i)*6*e:e<1/2?t:e<2/3?i+(t-i)*6*(2/3-e):i}function yh(i,t,e,n,s){for(let r=0,o=i.length-3;r<=o;r+=3){Ss.fromArray(i,r);let a=s.x*Math.abs(Ss.x)+s.y*Math.abs(Ss.y)+s.z*Math.abs(Ss.z),c=t.dot(Ss),l=e.dot(Ss),h=n.dot(Ss);if(Math.max(-Math.max(c,l,h),Math.min(c,l,h))>a)return!1}return!0}function wf(i){return i.buffer._uuid===void 0&&(i.buffer._uuid=yi()),i.byteOffset===0&&i.byteLength===i.buffer.byteLength?i.buffer._uuid:i.buffer._uuid+":"+i.byteOffset+":"+i.byteLength}function Og(i,t,e,n,s,r,o,a){let c;if(t.side===vn?c=n.intersectTriangle(o,r,s,!0,a):c=n.intersectTriangle(s,r,o,t.side===Kn,a),c===null)return null;Wa.copy(a),Wa.applyMatrix4(i.matrixWorld);let l=e.ray.origin.distanceTo(Wa);return l<e.near||l>e.far?null:{distance:l,point:Wa.clone(),object:i}}function Xa(i,t,e,n,s,r,o,a,c,l){i.getVertexPosition(a,za),i.getVertexPosition(c,Ha),i.getVertexPosition(l,Ga);let h=Og(i,t,e,n,za,Ha,Ga,Rf);if(h){let d=new H;os.getBarycoord(Rf,za,Ha,Ga,d),s&&(h.uv=os.getInterpolatedAttribute(s,a,c,l,d,new Kt)),r&&(h.uv1=os.getInterpolatedAttribute(r,a,c,l,d,new Kt)),o&&(h.normal=os.getInterpolatedAttribute(o,a,c,l,d,new H),h.normal.dot(n.direction)>0&&h.normal.multiplyScalar(-1));let u={a,b:c,c:l,normal:new H,materialIndex:0};os.getNormal(za,Ha,Ga,u.normal),h.face=u,h.barycoord=d}return h}function $a(i,t,e,n,s,r,o){let a=i.geometry.attributes.position;if(pc.fromBufferAttribute(a,s),mc.fromBufferAttribute(a,r),e.distanceSqToSegment(pc,mc,Ah,Bf)>n)return;Ah.applyMatrix4(i.matrixWorld);let l=t.ray.origin.distanceTo(Ah);if(!(l<t.near||l>t.far))return{distance:l,point:Bf.clone().applyMatrix4(i.matrixWorld),index:o,face:null,faceIndex:null,barycoord:null,object:i}}function Gf(i,t,e,n,s,r,o){let a=Fh.distanceSqToPoint(i);if(a<e){let c=new H;Fh.closestPointToPoint(i,c),c.applyMatrix4(n);let l=s.ray.origin.distanceTo(c);if(l<s.near||l>s.far)return;r.push({distance:l,distanceToRay:Math.sqrt(a),point:c,index:t,face:null,faceIndex:null,barycoord:null,object:o})}}function zs(i){let t={};for(let e in i){t[e]={};for(let n in i[e]){let s=i[e][n];if(Vf(s))s.isRenderTargetTexture?(Pt("UniformsUtils: Textures of render targets cannot be cloned via cloneUniforms() or mergeUniforms()."),t[e][n]=null):t[e][n]=s.clone();else if(Array.isArray(s))if(Vf(s[0])){let r=[];for(let o=0,a=s.length;o<a;o++)r[o]=s[o].clone();t[e][n]=r}else t[e][n]=s.slice();else t[e][n]=s}}return t}function an(i){let t={};for(let e=0;e<i.length;e++){let n=zs(i[e]);for(let s in n)t[s]=n[s]}return t}function Vf(i){return i&&(i.isColor||i.isMatrix3||i.isMatrix4||i.isVector2||i.isVector3||i.isVector4||i.isTexture||i.isQuaternion)}function Gg(i){let t=[];for(let e=0;e<i.length;e++)t.push(i[e].clone());return t}function _u(i){let t=i.getRenderTarget();return t===null?i.outputColorSpace:t.isXRRenderTarget===!0?t.texture.colorSpace:Yt.workingColorSpace}function rs(i,t){return!i||i.constructor===t?i:typeof t.BYTES_PER_ELEMENT=="number"?new t(i):Array.prototype.slice.call(i)}function ho(i){return i!==void 0&&i.inTangents!==void 0&&i.outTangents!==void 0}function Xg(i){function t(s,r){return i[s]-i[r]}let e=i.length,n=new Array(e);for(let s=0;s!==e;++s)n[s]=s;return n.sort(t),n}function Wf(i,t,e){let n=i.length,s=new i.constructor(n);for(let r=0,o=0;o!==n;++r){let a=e[r]*t;for(let c=0;c!==t;++c)s[o++]=i[a+c]}return s}function qg(i,t,e,n){let s=1,r=i[0];for(;r!==void 0&&r[n]===void 0;)r=i[s++];if(r===void 0)return;let o=r[n];if(o!==void 0)if(Array.isArray(o))do o=r[n],o!==void 0&&(t.push(r.time),e.push(...o)),r=i[s++];while(r!==void 0);else if(o.toArray!==void 0)do o=r[n],o!==void 0&&(t.push(r.time),o.toArray(e,e.length)),r=i[s++];while(r!==void 0);else do o=r[n],o!==void 0&&(t.push(r.time),e.push(o)),r=i[s++];while(r!==void 0)}function Op(i,t,e,n,s){let r=1-i;return r*r*r*t+3*r*r*i*e+3*r*i*i*n+i*i*i*s}function Yg(i,t,e,n,s){let r=1-i;return 3*r*r*(e-t)+6*r*i*(n-e)+3*i*i*(s-n)}function Kg(i,t,e,n,s){let r=(i-t)/(s-t);for(let o=0;o<8;o++){let a=Op(r,t,e,n,s)-i;if(Math.abs(a)<1e-10)break;let c=Yg(r,t,e,n,s);if(Math.abs(c)<1e-10)break;r=Math.max(0,Math.min(1,r-a/c))}return r}function Xf(i,t){for(let e=0,n=i.length;e!==n;e+=2)i[e]+=t}function qf(i,t){for(let e=0,n=i.length;e!==n;e+=2)i[e]*=t}function Zg(i){switch(i.toLowerCase()){case"scalar":case"double":case"float":case"number":case"integer":return Bi;case"vector":case"vector2":case"vector3":case"vector4":return ls;case"color":return Lo;case"quaternion":return ki;case"bool":case"boolean":return Oi;case"string":return zi}throw new Error("THREE.KeyframeTrack: Unsupported typeName: "+i)}function $g(i){if(i.type===void 0)throw new Error("THREE.KeyframeTrack: track type undefined, can not parse");let t=Zg(i.type);if(i.times===void 0){let n=[],s=[];qg(i.keys,n,s,"value"),i.times=n,i.values=s}let e;return t.parse!==void 0?e=t.parse(i):e=new t(i.name,i.times,i.values,i.interpolation),ho(i.settings)&&(e.settings={inTangents:rs(i.settings.inTangents,Float32Array),outTangents:rs(i.settings.outTangents,Float32Array)}),e}function Yf(i){try{let t=i.slice(i.indexOf(":")+1);return new URL(t).protocol==="blob:"}catch{return!1}}function Mu(i,t,e,n){let s=rx(n);switch(e){case ou:return i*t;case Dc:return i*t/s.components*s.byteLength;case Nc:return i*t/s.components*s.byteLength;case us:return i*t*2/s.components*s.byteLength;case Fc:return i*t*2/s.components*s.byteLength;case au:return i*t*3/s.components*s.byteLength;case Jn:return i*t*4/s.components*s.byteLength;case Uc:return i*t*4/s.components*s.byteLength;case Go:case Vo:return Math.floor((i+3)/4)*Math.floor((t+3)/4)*8;case Wo:case Xo:return Math.floor((i+3)/4)*Math.floor((t+3)/4)*16;case Bc:case zc:return Math.max(i,16)*Math.max(t,8)/4;case Oc:case kc:return Math.max(i,8)*Math.max(t,8)/2;case Hc:case Gc:case Wc:case Xc:return Math.floor((i+3)/4)*Math.floor((t+3)/4)*8;case Vc:case qo:case qc:return Math.floor((i+3)/4)*Math.floor((t+3)/4)*16;case Yc:return Math.floor((i+3)/4)*Math.floor((t+3)/4)*16;case Kc:return Math.floor((i+4)/5)*Math.floor((t+3)/4)*16;case Zc:return Math.floor((i+4)/5)*Math.floor((t+4)/5)*16;case $c:return Math.floor((i+5)/6)*Math.floor((t+4)/5)*16;case Jc:return Math.floor((i+5)/6)*Math.floor((t+5)/6)*16;case jc:return Math.floor((i+7)/8)*Math.floor((t+4)/5)*16;case Qc:return Math.floor((i+7)/8)*Math.floor((t+5)/6)*16;case tl:return Math.floor((i+7)/8)*Math.floor((t+7)/8)*16;case el:return Math.floor((i+9)/10)*Math.floor((t+4)/5)*16;case nl:return Math.floor((i+9)/10)*Math.floor((t+5)/6)*16;case il:return Math.floor((i+9)/10)*Math.floor((t+7)/8)*16;case sl:return Math.floor((i+9)/10)*Math.floor((t+9)/10)*16;case rl:return Math.floor((i+11)/12)*Math.floor((t+9)/10)*16;case ol:return Math.floor((i+11)/12)*Math.floor((t+11)/12)*16;case al:case cl:case ll:return Math.ceil(i/4)*Math.ceil(t/4)*16;case hl:case ul:return Math.ceil(i/4)*Math.ceil(t/4)*8;case Yo:case dl:return Math.ceil(i/4)*Math.ceil(t/4)*16}throw new Error(`Unable to determine texture byte length for ${e} format.`)}function rx(i){switch(i){case Pn:case nu:return{byteLength:1,components:1};case Or:case iu:case ci:return{byteLength:2,components:1};case Ic:case Lc:return{byteLength:2,components:4};case ai:case Pc:case Bn:return{byteLength:4,components:1};case su:case ru:return{byteLength:4,components:3}}throw new Error(`THREE.TextureUtils: Unknown texture type ${i}.`)}var jf,Gh,Qf,zo,tp,Lr,Kn,vn,Zn,Fs,Dr,Vh,Wh,Xh,ep,Us,np,ip,sp,rp,op,ap,cp,lp,qh,Yh,hp,up,dp,fp,pp,mp,gp,xp,_p,ic,sc,rc,mr,oc,ac,cc,lc,Kh,yp,vp,_i,Zh,$h,Jh,Ho,jh,Qh,tu,Ph,Mp,eu,Os,Nr,Fr,Rc,as,qn,gr,Le,Cc,Bs,ke,Ur,$n,Pn,nu,iu,Or,Pc,ai,Bn,ci,Ic,Lc,ks,su,ru,ou,au,Jn,Di,Gi,Dc,Nc,us,Fc,Uc,Go,Vo,Wo,Xo,Oc,Bc,kc,zc,Hc,Gc,Vc,Wc,Xc,qo,qc,Yc,Kc,Zc,$c,Jc,jc,Qc,tl,el,nl,il,sl,rl,ol,al,cl,ll,hl,ul,Yo,dl,As,Rs,ec,Ih,Lh,Dh,Nh,bp,cu,Ko,Br,Sp,fl,Tp,Vi,Pe,gn,po,oe,nc,wp,Ep,Ap,Rp,lu,Cp,Pp,hu,uu,du,fu,Yn,xr,df,yr,Np,fi,rn,ff,uo,Cs,ml,bu,Kt,Un,Su,H,oh,pf,Tu,kt,ah,mf,gf,Yt,tr,hc,bg,vr,Sg,lh,ze,wu,le,uc,On,go,dc,Ac,Bt,er,ii,Tg,wg,ts,Pa,Nn,xf,_f,Ni,xo,Eg,yf,nr,Ei,Ia,no,Ag,Rg,vf,Mf,bf,Sf,Cg,ir,hh,Te,wn,Pg,Mr,Fp,es,La,Ft,on,_o,si,Ai,dh,Ri,sr,rr,Tf,fh,ph,mh,gh,xh,_h,os,xn,Ci,ri,Da,or,ar,cr,ns,is,bs,io,Na,Fa,Ss,Fe,Ua,Ig,Qe,yo,vo,mn,Lg,so,vh,En,Dg,Xn,Mh,lr,Fn,ro,Ke,An,br,pn,Sr,bh,Ng,Fg,oi,Ug,Rn,Pi,Sh,Oa,Ba,Ps,pi,Ef,Ts,ka,Af,za,Ha,Ga,Th,Va,Rf,Wa,_n,oo,Cf,Pf,Bg,If,qa,wh,Lf,Eh,Mo,Tr,wr,Df,kg,bo,Fi,hr,Nf,Ya,Ff,zg,ao,co,So,ws,Hg,Ka,cs,Uf,fc,Er,pc,mc,Of,lo,Za,Ah,Bf,Is,kf,zf,To,wo,Ar,Hf,Fh,Ja,ja,Eo,Ao,Ro,Ui,Co,Po,Rr,Io,Up,Vg,Wg,mi,gc,Ls,yn,xc,_c,gi,yc,vc,Mc,bc,Cn,Oi,Lo,Bi,Sc,ki,zi,ls,Do,di,Tc,Bp,xi,Ii,Uh,Cr,ur,wc,No,Ds,Fo,Rh,Kf,Zf,Pr,Qa,tc,ui,Uo,ss,$f,Jf,Be,Oh,Oo,Bh,Bo,Ns,kh,hs,Hi,Ch,ko,dr,fr,Ir,Ec,yu,Jg,vu,jg,Qg,tx,ex,nx,ix,sx,zh,_e,ES,Eu,Hh,Au=_s(()=>{jf=0,Gh=1,Qf=2,zo=1,tp=2,Lr=3,Kn=0,vn=1,Zn=2,Fs=0,Dr=1,Vh=2,Wh=3,Xh=4,ep=5,Us=100,np=101,ip=102,sp=103,rp=104,op=200,ap=201,cp=202,lp=203,qh=204,Yh=205,hp=206,up=207,dp=208,fp=209,pp=210,mp=211,gp=212,xp=213,_p=214,ic=0,sc=1,rc=2,mr=3,oc=4,ac=5,cc=6,lc=7,Kh=0,yp=1,vp=2,_i=0,Zh=1,$h=2,Jh=3,Ho=4,jh=5,Qh=6,tu=7,Ph="attached",Mp="detached",eu=300,Os=301,Nr=302,Fr=303,Rc=304,as=1e3,qn=1001,gr=1002,Le=1003,Cc=1004,Bs=1005,ke=1006,Ur=1007,$n=1008,Pn=1009,nu=1010,iu=1011,Or=1012,Pc=1013,ai=1014,Bn=1015,ci=1016,Ic=1017,Lc=1018,ks=1020,su=35902,ru=35899,ou=1021,au=1022,Jn=1023,Di=1026,Gi=1027,Dc=1028,Nc=1029,us=1030,Fc=1031,Uc=1033,Go=33776,Vo=33777,Wo=33778,Xo=33779,Oc=35840,Bc=35841,kc=35842,zc=35843,Hc=36196,Gc=37492,Vc=37496,Wc=37488,Xc=37489,qo=37490,qc=37491,Yc=37808,Kc=37809,Zc=37810,$c=37811,Jc=37812,jc=37813,Qc=37814,tl=37815,el=37816,nl=37817,il=37818,sl=37819,rl=37820,ol=37821,al=36492,cl=36494,ll=36495,hl=36283,ul=36284,Yo=36285,dl=36286,As=2300,Rs=2301,ec=2302,Ih=2303,Lh=2400,Dh=2401,Nh=2402,bp=2500,cu=0,Ko=1,Br=2,Sp=3200,fl=0,Tp=1,Vi="",Pe="srgb",gn="srgb-linear",po="linear",oe="srgb",nc=7680,wp=519,Ep=512,Ap=513,Rp=514,lu=515,Cp=516,Pp=517,hu=518,uu=519,du=35044,fu="300 es",Yn=2e3,xr=2001;df={},yr=null;Np={[ic]:ic,[rc]:cc,[oc]:oc,[mr]:ac,[sc]:sc,[cc]:rc,[lc]:lc,[ac]:mr},fi=class{addEventListener(t,e){this._listeners===void 0&&(this._listeners={});let n=this._listeners;n[t]===void 0&&(n[t]=[]),n[t].indexOf(e)===-1&&n[t].push(e)}hasEventListener(t,e){let n=this._listeners;return n===void 0?!1:n[t]!==void 0&&n[t].indexOf(e)!==-1}removeEventListener(t,e){let n=this._listeners;if(n===void 0)return;let s=n[t];if(s!==void 0){let r=s.indexOf(e);r!==-1&&s.splice(r,1)}}dispatchEvent(t){let e=this._listeners;if(e===void 0)return;let n=e[t.type];if(n!==void 0){t.target=this;let s=n.slice(0);for(let r=0,o=s.length;r<o;r++)s[r].call(this,t);t.target=null}}},rn=["00","01","02","03","04","05","06","07","08","09","0a","0b","0c","0d","0e","0f","10","11","12","13","14","15","16","17","18","19","1a","1b","1c","1d","1e","1f","20","21","22","23","24","25","26","27","28","29","2a","2b","2c","2d","2e","2f","30","31","32","33","34","35","36","37","38","39","3a","3b","3c","3d","3e","3f","40","41","42","43","44","45","46","47","48","49","4a","4b","4c","4d","4e","4f","50","51","52","53","54","55","56","57","58","59","5a","5b","5c","5d","5e","5f","60","61","62","63","64","65","66","67","68","69","6a","6b","6c","6d","6e","6f","70","71","72","73","74","75","76","77","78","79","7a","7b","7c","7d","7e","7f","80","81","82","83","84","85","86","87","88","89","8a","8b","8c","8d","8e","8f","90","91","92","93","94","95","96","97","98","99","9a","9b","9c","9d","9e","9f","a0","a1","a2","a3","a4","a5","a6","a7","a8","a9","aa","ab","ac","ad","ae","af","b0","b1","b2","b3","b4","b5","b6","b7","b8","b9","ba","bb","bc","bd","be","bf","c0","c1","c2","c3","c4","c5","c6","c7","c8","c9","ca","cb","cc","cd","ce","cf","d0","d1","d2","d3","d4","d5","d6","d7","d8","d9","da","db","dc","dd","de","df","e0","e1","e2","e3","e4","e5","e6","e7","e8","e9","ea","eb","ec","ed","ee","ef","f0","f1","f2","f3","f4","f5","f6","f7","f8","f9","fa","fb","fc","fd","fe","ff"],ff=1234567,uo=Math.PI/180,Cs=180/Math.PI;ml={DEG2RAD:uo,RAD2DEG:Cs,generateUUID:yi,clamp:Jt,euclideanModulo:pu,mapLinear:og,inverseLerp:ag,lerp:fo,damp:cg,pingpong:lg,smoothstep:hg,smootherstep:ug,randInt:dg,randFloat:fg,randFloatSpread:pg,seededRandom:mg,degToRad:gg,radToDeg:xg,isPowerOfTwo:_g,ceilPowerOfTwo:yg,floorPowerOfTwo:mu,setQuaternionFromProperEuler:vg,normalize:xu,denormalize:gu},bu=class bu{constructor(t=0,e=0){this.x=t,this.y=e}get width(){return this.x}set width(t){this.x=t}get height(){return this.y}set height(t){this.y=t}set(t,e){return this.x=t,this.y=e,this}setScalar(t){return this.x=t,this.y=t,this}setX(t){return this.x=t,this}setY(t){return this.y=t,this}setComponent(t,e){switch(t){case 0:this.x=e;break;case 1:this.y=e;break;default:throw new Error("THREE.Vector2: index is out of range: "+t)}return this}getComponent(t){switch(t){case 0:return this.x;case 1:return this.y;default:throw new Error("THREE.Vector2: index is out of range: "+t)}}clone(){return new this.constructor(this.x,this.y)}copy(t){return this.x=t.x,this.y=t.y,this}add(t){return this.x+=t.x,this.y+=t.y,this}addScalar(t){return this.x+=t,this.y+=t,this}addVectors(t,e){return this.x=t.x+e.x,this.y=t.y+e.y,this}addScaledVector(t,e){return this.x+=t.x*e,this.y+=t.y*e,this}sub(t){return this.x-=t.x,this.y-=t.y,this}subScalar(t){return this.x-=t,this.y-=t,this}subVectors(t,e){return this.x=t.x-e.x,this.y=t.y-e.y,this}multiply(t){return this.x*=t.x,this.y*=t.y,this}multiplyScalar(t){return this.x*=t,this.y*=t,this}divide(t){return this.x/=t.x,this.y/=t.y,this}divideScalar(t){return this.multiplyScalar(1/t)}applyMatrix3(t){let e=this.x,n=this.y,s=t.elements;return this.x=s[0]*e+s[3]*n+s[6],this.y=s[1]*e+s[4]*n+s[7],this}min(t){return this.x=Math.min(this.x,t.x),this.y=Math.min(this.y,t.y),this}max(t){return this.x=Math.max(this.x,t.x),this.y=Math.max(this.y,t.y),this}clamp(t,e){return this.x=Jt(this.x,t.x,e.x),this.y=Jt(this.y,t.y,e.y),this}clampScalar(t,e){return this.x=Jt(this.x,t,e),this.y=Jt(this.y,t,e),this}clampLength(t,e){let n=this.length();return this.divideScalar(n||1).multiplyScalar(Jt(n,t,e))}floor(){return this.x=Math.floor(this.x),this.y=Math.floor(this.y),this}ceil(){return this.x=Math.ceil(this.x),this.y=Math.ceil(this.y),this}round(){return this.x=Math.round(this.x),this.y=Math.round(this.y),this}roundToZero(){return this.x=Math.trunc(this.x),this.y=Math.trunc(this.y),this}negate(){return this.x=-this.x,this.y=-this.y,this}dot(t){return this.x*t.x+this.y*t.y}cross(t){return this.x*t.y-this.y*t.x}lengthSq(){return this.x*this.x+this.y*this.y}length(){return Math.sqrt(this.x*this.x+this.y*this.y)}manhattanLength(){return Math.abs(this.x)+Math.abs(this.y)}normalize(){return this.divideScalar(this.length()||1)}angle(){return Math.atan2(-this.y,-this.x)+Math.PI}angleTo(t){let e=Math.sqrt(this.lengthSq()*t.lengthSq());if(e===0)return Math.PI/2;let n=this.dot(t)/e;return Math.acos(Jt(n,-1,1))}distanceTo(t){return Math.sqrt(this.distanceToSquared(t))}distanceToSquared(t){let e=this.x-t.x,n=this.y-t.y;return e*e+n*n}manhattanDistanceTo(t){return Math.abs(this.x-t.x)+Math.abs(this.y-t.y)}setLength(t){return this.normalize().multiplyScalar(t)}lerp(t,e){return this.x+=(t.x-this.x)*e,this.y+=(t.y-this.y)*e,this}lerpVectors(t,e,n){return this.x=t.x+(e.x-t.x)*n,this.y=t.y+(e.y-t.y)*n,this}equals(t){return t.x===this.x&&t.y===this.y}fromArray(t,e=0){return this.x=t[e],this.y=t[e+1],this}toArray(t=[],e=0){return t[e]=this.x,t[e+1]=this.y,t}fromBufferAttribute(t,e){return this.x=t.getX(e),this.y=t.getY(e),this}rotateAround(t,e){let n=Math.cos(e),s=Math.sin(e),r=this.x-t.x,o=this.y-t.y;return this.x=r*n-o*s+t.x,this.y=r*s+o*n+t.y,this}random(){return this.x=Math.random(),this.y=Math.random(),this}*[Symbol.iterator](){yield this.x,yield this.y}};bu.prototype.isVector2=!0;Kt=bu,Un=class{constructor(t=0,e=0,n=0,s=1){this.isQuaternion=!0,this._x=t,this._y=e,this._z=n,this._w=s}static slerpFlat(t,e,n,s,r,o,a){let c=n[s+0],l=n[s+1],h=n[s+2],d=n[s+3],u=r[o+0],f=r[o+1],m=r[o+2],y=r[o+3];if(d!==y||c!==u||l!==f||h!==m){let p=c*u+l*f+h*m+d*y;p<0&&(u=-u,f=-f,m=-m,y=-y,p=-p);let g=1-a;if(p<.9995){let x=Math.acos(p),M=Math.sin(x);g=Math.sin(g*x)/M,a=Math.sin(a*x)/M,c=c*g+u*a,l=l*g+f*a,h=h*g+m*a,d=d*g+y*a}else{c=c*g+u*a,l=l*g+f*a,h=h*g+m*a,d=d*g+y*a;let x=1/Math.sqrt(c*c+l*l+h*h+d*d);c*=x,l*=x,h*=x,d*=x}}t[e]=c,t[e+1]=l,t[e+2]=h,t[e+3]=d}static multiplyQuaternionsFlat(t,e,n,s,r,o){let a=n[s],c=n[s+1],l=n[s+2],h=n[s+3],d=r[o],u=r[o+1],f=r[o+2],m=r[o+3];return t[e]=a*m+h*d+c*f-l*u,t[e+1]=c*m+h*u+l*d-a*f,t[e+2]=l*m+h*f+a*u-c*d,t[e+3]=h*m-a*d-c*u-l*f,t}get x(){return this._x}set x(t){this._x=t,this._onChangeCallback()}get y(){return this._y}set y(t){this._y=t,this._onChangeCallback()}get z(){return this._z}set z(t){this._z=t,this._onChangeCallback()}get w(){return this._w}set w(t){this._w=t,this._onChangeCallback()}set(t,e,n,s){return this._x=t,this._y=e,this._z=n,this._w=s,this._onChangeCallback(),this}clone(){return new this.constructor(this._x,this._y,this._z,this._w)}copy(t){return this._x=t.x,this._y=t.y,this._z=t.z,this._w=t.w,this._onChangeCallback(),this}setFromEuler(t,e=!0){let n=t._x,s=t._y,r=t._z,o=t._order,a=Math.cos,c=Math.sin,l=a(n/2),h=a(s/2),d=a(r/2),u=c(n/2),f=c(s/2),m=c(r/2);switch(o){case"XYZ":this._x=u*h*d+l*f*m,this._y=l*f*d-u*h*m,this._z=l*h*m+u*f*d,this._w=l*h*d-u*f*m;break;case"YXZ":this._x=u*h*d+l*f*m,this._y=l*f*d-u*h*m,this._z=l*h*m-u*f*d,this._w=l*h*d+u*f*m;break;case"ZXY":this._x=u*h*d-l*f*m,this._y=l*f*d+u*h*m,this._z=l*h*m+u*f*d,this._w=l*h*d-u*f*m;break;case"ZYX":this._x=u*h*d-l*f*m,this._y=l*f*d+u*h*m,this._z=l*h*m-u*f*d,this._w=l*h*d+u*f*m;break;case"YZX":this._x=u*h*d+l*f*m,this._y=l*f*d+u*h*m,this._z=l*h*m-u*f*d,this._w=l*h*d-u*f*m;break;case"XZY":this._x=u*h*d-l*f*m,this._y=l*f*d-u*h*m,this._z=l*h*m+u*f*d,this._w=l*h*d+u*f*m;break;default:Pt("Quaternion: .setFromEuler() encountered an unknown order: "+o)}return e===!0&&this._onChangeCallback(),this}setFromAxisAngle(t,e){let n=e/2,s=Math.sin(n);return this._x=t.x*s,this._y=t.y*s,this._z=t.z*s,this._w=Math.cos(n),this._onChangeCallback(),this}setFromRotationMatrix(t){let e=t.elements,n=e[0],s=e[4],r=e[8],o=e[1],a=e[5],c=e[9],l=e[2],h=e[6],d=e[10],u=n+a+d;if(u>0){let f=.5/Math.sqrt(u+1);this._w=.25/f,this._x=(h-c)*f,this._y=(r-l)*f,this._z=(o-s)*f}else if(n>a&&n>d){let f=2*Math.sqrt(1+n-a-d);this._w=(h-c)/f,this._x=.25*f,this._y=(s+o)/f,this._z=(r+l)/f}else if(a>d){let f=2*Math.sqrt(1+a-n-d);this._w=(r-l)/f,this._x=(s+o)/f,this._y=.25*f,this._z=(c+h)/f}else{let f=2*Math.sqrt(1+d-n-a);this._w=(o-s)/f,this._x=(r+l)/f,this._y=(c+h)/f,this._z=.25*f}return this._onChangeCallback(),this}setFromUnitVectors(t,e){let n=t.dot(e)+1;return n<1e-8?(n=0,Math.abs(t.x)>Math.abs(t.z)?(this._x=-t.y,this._y=t.x,this._z=0,this._w=n):(this._x=0,this._y=-t.z,this._z=t.y,this._w=n)):(this._x=t.y*e.z-t.z*e.y,this._y=t.z*e.x-t.x*e.z,this._z=t.x*e.y-t.y*e.x,this._w=n),this.normalize()}angleTo(t){return 2*Math.acos(Math.abs(Jt(this.dot(t),-1,1)))}rotateTowards(t,e){let n=this.angleTo(t);if(n===0)return this;let s=Math.min(1,e/n);return this.slerp(t,s),this}identity(){return this.set(0,0,0,1)}invert(){return this.conjugate()}conjugate(){return this._x*=-1,this._y*=-1,this._z*=-1,this._onChangeCallback(),this}dot(t){return this._x*t._x+this._y*t._y+this._z*t._z+this._w*t._w}lengthSq(){return this._x*this._x+this._y*this._y+this._z*this._z+this._w*this._w}length(){return Math.sqrt(this._x*this._x+this._y*this._y+this._z*this._z+this._w*this._w)}normalize(){let t=this.length();return t===0?(this._x=0,this._y=0,this._z=0,this._w=1):(t=1/t,this._x=this._x*t,this._y=this._y*t,this._z=this._z*t,this._w=this._w*t),this._onChangeCallback(),this}multiply(t){return this.multiplyQuaternions(this,t)}premultiply(t){return this.multiplyQuaternions(t,this)}multiplyQuaternions(t,e){let n=t._x,s=t._y,r=t._z,o=t._w,a=e._x,c=e._y,l=e._z,h=e._w;return this._x=n*h+o*a+s*l-r*c,this._y=s*h+o*c+r*a-n*l,this._z=r*h+o*l+n*c-s*a,this._w=o*h-n*a-s*c-r*l,this._onChangeCallback(),this}slerp(t,e){let n=t._x,s=t._y,r=t._z,o=t._w,a=this.dot(t);a<0&&(n=-n,s=-s,r=-r,o=-o,a=-a);let c=1-e;if(a<.9995){let l=Math.acos(a),h=Math.sin(l);c=Math.sin(c*l)/h,e=Math.sin(e*l)/h,this._x=this._x*c+n*e,this._y=this._y*c+s*e,this._z=this._z*c+r*e,this._w=this._w*c+o*e,this._onChangeCallback()}else this._x=this._x*c+n*e,this._y=this._y*c+s*e,this._z=this._z*c+r*e,this._w=this._w*c+o*e,this.normalize();return this}slerpQuaternions(t,e,n){return this.copy(t).slerp(e,n)}random(){let t=2*Math.PI*Math.random(),e=2*Math.PI*Math.random(),n=Math.random(),s=Math.sqrt(1-n),r=Math.sqrt(n);return this.set(s*Math.sin(t),s*Math.cos(t),r*Math.sin(e),r*Math.cos(e))}equals(t){return t._x===this._x&&t._y===this._y&&t._z===this._z&&t._w===this._w}fromArray(t,e=0){return this._x=t[e],this._y=t[e+1],this._z=t[e+2],this._w=t[e+3],this._onChangeCallback(),this}toArray(t=[],e=0){return t[e]=this._x,t[e+1]=this._y,t[e+2]=this._z,t[e+3]=this._w,t}fromBufferAttribute(t,e){return this._x=t.getX(e),this._y=t.getY(e),this._z=t.getZ(e),this._w=t.getW(e),this._onChangeCallback(),this}toJSON(){return this.toArray()}_onChange(t){return this._onChangeCallback=t,this}_onChangeCallback(){}*[Symbol.iterator](){yield this._x,yield this._y,yield this._z,yield this._w}},Su=class Su{constructor(t=0,e=0,n=0){this.x=t,this.y=e,this.z=n}set(t,e,n){return n===void 0&&(n=this.z),this.x=t,this.y=e,this.z=n,this}setScalar(t){return this.x=t,this.y=t,this.z=t,this}setX(t){return this.x=t,this}setY(t){return this.y=t,this}setZ(t){return this.z=t,this}setComponent(t,e){switch(t){case 0:this.x=e;break;case 1:this.y=e;break;case 2:this.z=e;break;default:throw new Error("THREE.Vector3: index is out of range: "+t)}return this}getComponent(t){switch(t){case 0:return this.x;case 1:return this.y;case 2:return this.z;default:throw new Error("THREE.Vector3: index is out of range: "+t)}}clone(){return new this.constructor(this.x,this.y,this.z)}copy(t){return this.x=t.x,this.y=t.y,this.z=t.z,this}add(t){return this.x+=t.x,this.y+=t.y,this.z+=t.z,this}addScalar(t){return this.x+=t,this.y+=t,this.z+=t,this}addVectors(t,e){return this.x=t.x+e.x,this.y=t.y+e.y,this.z=t.z+e.z,this}addScaledVector(t,e){return this.x+=t.x*e,this.y+=t.y*e,this.z+=t.z*e,this}sub(t){return this.x-=t.x,this.y-=t.y,this.z-=t.z,this}subScalar(t){return this.x-=t,this.y-=t,this.z-=t,this}subVectors(t,e){return this.x=t.x-e.x,this.y=t.y-e.y,this.z=t.z-e.z,this}multiply(t){return this.x*=t.x,this.y*=t.y,this.z*=t.z,this}multiplyScalar(t){return this.x*=t,this.y*=t,this.z*=t,this}multiplyVectors(t,e){return this.x=t.x*e.x,this.y=t.y*e.y,this.z=t.z*e.z,this}applyEuler(t){return this.applyQuaternion(pf.setFromEuler(t))}applyAxisAngle(t,e){return this.applyQuaternion(pf.setFromAxisAngle(t,e))}applyMatrix3(t){let e=this.x,n=this.y,s=this.z,r=t.elements;return this.x=r[0]*e+r[3]*n+r[6]*s,this.y=r[1]*e+r[4]*n+r[7]*s,this.z=r[2]*e+r[5]*n+r[8]*s,this}applyNormalMatrix(t){return this.applyMatrix3(t).normalize()}applyMatrix4(t){let e=this.x,n=this.y,s=this.z,r=t.elements,o=1/(r[3]*e+r[7]*n+r[11]*s+r[15]);return this.x=(r[0]*e+r[4]*n+r[8]*s+r[12])*o,this.y=(r[1]*e+r[5]*n+r[9]*s+r[13])*o,this.z=(r[2]*e+r[6]*n+r[10]*s+r[14])*o,this}applyQuaternion(t){let e=this.x,n=this.y,s=this.z,r=t.x,o=t.y,a=t.z,c=t.w,l=2*(o*s-a*n),h=2*(a*e-r*s),d=2*(r*n-o*e);return this.x=e+c*l+o*d-a*h,this.y=n+c*h+a*l-r*d,this.z=s+c*d+r*h-o*l,this}project(t){return this.applyMatrix4(t.matrixWorldInverse).applyMatrix4(t.projectionMatrix)}unproject(t){return this.applyMatrix4(t.projectionMatrixInverse).applyMatrix4(t.matrixWorld)}transformDirection(t){let e=this.x,n=this.y,s=this.z,r=t.elements;return this.x=r[0]*e+r[4]*n+r[8]*s,this.y=r[1]*e+r[5]*n+r[9]*s,this.z=r[2]*e+r[6]*n+r[10]*s,this.normalize()}divide(t){return this.x/=t.x,this.y/=t.y,this.z/=t.z,this}divideScalar(t){return this.multiplyScalar(1/t)}min(t){return this.x=Math.min(this.x,t.x),this.y=Math.min(this.y,t.y),this.z=Math.min(this.z,t.z),this}max(t){return this.x=Math.max(this.x,t.x),this.y=Math.max(this.y,t.y),this.z=Math.max(this.z,t.z),this}clamp(t,e){return this.x=Jt(this.x,t.x,e.x),this.y=Jt(this.y,t.y,e.y),this.z=Jt(this.z,t.z,e.z),this}clampScalar(t,e){return this.x=Jt(this.x,t,e),this.y=Jt(this.y,t,e),this.z=Jt(this.z,t,e),this}clampLength(t,e){let n=this.length();return this.divideScalar(n||1).multiplyScalar(Jt(n,t,e))}floor(){return this.x=Math.floor(this.x),this.y=Math.floor(this.y),this.z=Math.floor(this.z),this}ceil(){return this.x=Math.ceil(this.x),this.y=Math.ceil(this.y),this.z=Math.ceil(this.z),this}round(){return this.x=Math.round(this.x),this.y=Math.round(this.y),this.z=Math.round(this.z),this}roundToZero(){return this.x=Math.trunc(this.x),this.y=Math.trunc(this.y),this.z=Math.trunc(this.z),this}negate(){return this.x=-this.x,this.y=-this.y,this.z=-this.z,this}dot(t){return this.x*t.x+this.y*t.y+this.z*t.z}lengthSq(){return this.x*this.x+this.y*this.y+this.z*this.z}length(){return Math.sqrt(this.x*this.x+this.y*this.y+this.z*this.z)}manhattanLength(){return Math.abs(this.x)+Math.abs(this.y)+Math.abs(this.z)}normalize(){return this.divideScalar(this.length()||1)}setLength(t){return this.normalize().multiplyScalar(t)}lerp(t,e){return this.x+=(t.x-this.x)*e,this.y+=(t.y-this.y)*e,this.z+=(t.z-this.z)*e,this}lerpVectors(t,e,n){return this.x=t.x+(e.x-t.x)*n,this.y=t.y+(e.y-t.y)*n,this.z=t.z+(e.z-t.z)*n,this}cross(t){return this.crossVectors(this,t)}crossVectors(t,e){let n=t.x,s=t.y,r=t.z,o=e.x,a=e.y,c=e.z;return this.x=s*c-r*a,this.y=r*o-n*c,this.z=n*a-s*o,this}projectOnVector(t){let e=t.lengthSq();if(e===0)return this.set(0,0,0);let n=t.dot(this)/e;return this.copy(t).multiplyScalar(n)}projectOnPlane(t){return oh.copy(this).projectOnVector(t),this.sub(oh)}reflect(t){return this.sub(oh.copy(t).multiplyScalar(2*this.dot(t)))}angleTo(t){let e=Math.sqrt(this.lengthSq()*t.lengthSq());if(e===0)return Math.PI/2;let n=this.dot(t)/e;return Math.acos(Jt(n,-1,1))}distanceTo(t){return Math.sqrt(this.distanceToSquared(t))}distanceToSquared(t){let e=this.x-t.x,n=this.y-t.y,s=this.z-t.z;return e*e+n*n+s*s}manhattanDistanceTo(t){return Math.abs(this.x-t.x)+Math.abs(this.y-t.y)+Math.abs(this.z-t.z)}setFromSpherical(t){return this.setFromSphericalCoords(t.radius,t.phi,t.theta)}setFromSphericalCoords(t,e,n){let s=Math.sin(e)*t;return this.x=s*Math.sin(n),this.y=Math.cos(e)*t,this.z=s*Math.cos(n),this}setFromCylindrical(t){return this.setFromCylindricalCoords(t.radius,t.theta,t.y)}setFromCylindricalCoords(t,e,n){return this.x=t*Math.sin(e),this.y=n,this.z=t*Math.cos(e),this}setFromMatrixPosition(t){let e=t.elements;return this.x=e[12],this.y=e[13],this.z=e[14],this}setFromMatrixScale(t){let e=this.setFromMatrixColumn(t,0).length(),n=this.setFromMatrixColumn(t,1).length(),s=this.setFromMatrixColumn(t,2).length();return this.x=e,this.y=n,this.z=s,this}setFromMatrixColumn(t,e){return this.fromArray(t.elements,e*4)}setFromMatrix3Column(t,e){return this.fromArray(t.elements,e*3)}setFromEuler(t){return this.x=t._x,this.y=t._y,this.z=t._z,this}setFromColor(t){return this.x=t.r,this.y=t.g,this.z=t.b,this}equals(t){return t.x===this.x&&t.y===this.y&&t.z===this.z}fromArray(t,e=0){return this.x=t[e],this.y=t[e+1],this.z=t[e+2],this}toArray(t=[],e=0){return t[e]=this.x,t[e+1]=this.y,t[e+2]=this.z,t}fromBufferAttribute(t,e){return this.x=t.getX(e),this.y=t.getY(e),this.z=t.getZ(e),this}random(){return this.x=Math.random(),this.y=Math.random(),this.z=Math.random(),this}randomDirection(){let t=Math.random()*Math.PI*2,e=Math.random()*2-1,n=Math.sqrt(1-e*e);return this.x=n*Math.cos(t),this.y=e,this.z=n*Math.sin(t),this}*[Symbol.iterator](){yield this.x,yield this.y,yield this.z}};Su.prototype.isVector3=!0;H=Su,oh=new H,pf=new Un,Tu=class Tu{constructor(t,e,n,s,r,o,a,c,l){this.elements=[1,0,0,0,1,0,0,0,1],t!==void 0&&this.set(t,e,n,s,r,o,a,c,l)}set(t,e,n,s,r,o,a,c,l){let h=this.elements;return h[0]=t,h[1]=s,h[2]=a,h[3]=e,h[4]=r,h[5]=c,h[6]=n,h[7]=o,h[8]=l,this}identity(){return this.set(1,0,0,0,1,0,0,0,1),this}copy(t){let e=this.elements,n=t.elements;return e[0]=n[0],e[1]=n[1],e[2]=n[2],e[3]=n[3],e[4]=n[4],e[5]=n[5],e[6]=n[6],e[7]=n[7],e[8]=n[8],this}extractBasis(t,e,n){return t.setFromMatrix3Column(this,0),e.setFromMatrix3Column(this,1),n.setFromMatrix3Column(this,2),this}setFromMatrix4(t){let e=t.elements;return this.set(e[0],e[4],e[8],e[1],e[5],e[9],e[2],e[6],e[10]),this}multiply(t){return this.multiplyMatrices(this,t)}premultiply(t){return this.multiplyMatrices(t,this)}multiplyMatrices(t,e){let n=t.elements,s=e.elements,r=this.elements,o=n[0],a=n[3],c=n[6],l=n[1],h=n[4],d=n[7],u=n[2],f=n[5],m=n[8],y=s[0],p=s[3],g=s[6],x=s[1],M=s[4],v=s[7],E=s[2],w=s[5],_=s[8];return r[0]=o*y+a*x+c*E,r[3]=o*p+a*M+c*w,r[6]=o*g+a*v+c*_,r[1]=l*y+h*x+d*E,r[4]=l*p+h*M+d*w,r[7]=l*g+h*v+d*_,r[2]=u*y+f*x+m*E,r[5]=u*p+f*M+m*w,r[8]=u*g+f*v+m*_,this}multiplyScalar(t){let e=this.elements;return e[0]*=t,e[3]*=t,e[6]*=t,e[1]*=t,e[4]*=t,e[7]*=t,e[2]*=t,e[5]*=t,e[8]*=t,this}determinant(){let t=this.elements,e=t[0],n=t[1],s=t[2],r=t[3],o=t[4],a=t[5],c=t[6],l=t[7],h=t[8];return e*o*h-e*a*l-n*r*h+n*a*c+s*r*l-s*o*c}invert(){let t=this.elements,e=t[0],n=t[1],s=t[2],r=t[3],o=t[4],a=t[5],c=t[6],l=t[7],h=t[8],d=h*o-a*l,u=a*c-h*r,f=l*r-o*c,m=e*d+n*u+s*f;if(m===0)return this.set(0,0,0,0,0,0,0,0,0);let y=1/m;return t[0]=d*y,t[1]=(s*l-h*n)*y,t[2]=(a*n-s*o)*y,t[3]=u*y,t[4]=(h*e-s*c)*y,t[5]=(s*r-a*e)*y,t[6]=f*y,t[7]=(n*c-l*e)*y,t[8]=(o*e-n*r)*y,this}transpose(){let t,e=this.elements;return t=e[1],e[1]=e[3],e[3]=t,t=e[2],e[2]=e[6],e[6]=t,t=e[5],e[5]=e[7],e[7]=t,this}getNormalMatrix(t){return this.setFromMatrix4(t).invert().transpose()}transposeIntoArray(t){let e=this.elements;return t[0]=e[0],t[1]=e[3],t[2]=e[6],t[3]=e[1],t[4]=e[4],t[5]=e[7],t[6]=e[2],t[7]=e[5],t[8]=e[8],this}setUvTransform(t,e,n,s,r,o,a){let c=Math.cos(r),l=Math.sin(r);return this.set(n*c,n*l,-n*(c*o+l*a)+o+t,-s*l,s*c,-s*(-l*o+c*a)+a+e,0,0,1),this}scale(t,e){return Es("Matrix3: .scale() is deprecated. Use .makeScale() instead."),this.premultiply(ah.makeScale(t,e)),this}rotate(t){return Es("Matrix3: .rotate() is deprecated. Use .makeRotation() instead."),this.premultiply(ah.makeRotation(-t)),this}translate(t,e){return Es("Matrix3: .translate() is deprecated. Use .makeTranslation() instead."),this.premultiply(ah.makeTranslation(t,e)),this}makeTranslation(t,e){return t.isVector2?this.set(1,0,t.x,0,1,t.y,0,0,1):this.set(1,0,t,0,1,e,0,0,1),this}makeRotation(t){let e=Math.cos(t),n=Math.sin(t);return this.set(e,-n,0,n,e,0,0,0,1),this}makeScale(t,e){return this.set(t,0,0,0,e,0,0,0,1),this}equals(t){let e=this.elements,n=t.elements;for(let s=0;s<9;s++)if(e[s]!==n[s])return!1;return!0}fromArray(t,e=0){for(let n=0;n<9;n++)this.elements[n]=t[n+e];return this}toArray(t=[],e=0){let n=this.elements;return t[e]=n[0],t[e+1]=n[1],t[e+2]=n[2],t[e+3]=n[3],t[e+4]=n[4],t[e+5]=n[5],t[e+6]=n[6],t[e+7]=n[7],t[e+8]=n[8],t}clone(){return new this.constructor().fromArray(this.elements)}};Tu.prototype.isMatrix3=!0;kt=Tu,ah=new kt,mf=new kt().set(.4123908,.3575843,.1804808,.212639,.7151687,.0721923,.0193308,.1191948,.9505322),gf=new kt().set(3.2409699,-1.5373832,-.4986108,-.9692436,1.8759675,.0415551,.0556301,-.203977,1.0569715);Yt=Mg();hc=class{static getDataURL(t,e="image/png"){if(/^data:/i.test(t.src)||typeof HTMLCanvasElement>"u")return t.src;let n;if(t instanceof HTMLCanvasElement)n=t;else{tr===void 0&&(tr=_r("canvas")),tr.width=t.width,tr.height=t.height;let s=tr.getContext("2d");t instanceof ImageData?s.putImageData(t,0,0):s.drawImage(t,0,0,t.width,t.height),n=tr}return n.toDataURL(e)}static sRGBToLinear(t){if(typeof HTMLImageElement<"u"&&t instanceof HTMLImageElement||typeof HTMLCanvasElement<"u"&&t instanceof HTMLCanvasElement||typeof ImageBitmap<"u"&&t instanceof ImageBitmap){let e=_r("canvas");e.width=t.width,e.height=t.height;let n=e.getContext("2d");n.drawImage(t,0,0,t.width,t.height);let s=n.getImageData(0,0,t.width,t.height),r=s.data;for(let o=0;o<r.length;o++)r[o]=Li(r[o]/255)*255;return n.putImageData(s,0,0),e}else if(t.data){let e=t.data.slice(0);for(let n=0;n<e.length;n++)e instanceof Uint8Array||e instanceof Uint8ClampedArray?e[n]=Math.floor(Li(e[n]/255)*255):e[n]=Li(e[n]);return{data:e,width:t.width,height:t.height}}else return Pt("ImageUtils.sRGBToLinear(): Unsupported image type. No color space conversion applied."),t}},bg=0,vr=class{constructor(t=null){this.isTextureSource=!0,Object.defineProperty(this,"id",{value:bg++}),this.uuid=yi(),this.data=t,this.dataReady=!0,this.version=0}getSize(t){let e=this.data;return typeof HTMLVideoElement<"u"&&e instanceof HTMLVideoElement?t.set(e.videoWidth,e.videoHeight,0):typeof VideoFrame<"u"&&e instanceof VideoFrame?t.set(e.displayWidth,e.displayHeight,0):e!==null?t.set(e.width||0,e.height||0,e.depth||0):t.set(0,0,0),t}set needsUpdate(t){t===!0&&this.version++}toJSON(t){let e=t===void 0||typeof t=="string";if(!e&&t.images[this.uuid]!==void 0)return t.images[this.uuid];let n={uuid:this.uuid,url:""},s=this.data;if(s!==null){let r;if(Array.isArray(s)){r=[];for(let o=0,a=s.length;o<a;o++)s[o].isDataTexture?r.push(ch(s[o].image)):r.push(ch(s[o]))}else r=ch(s);n.url=r}return e||(t.images[this.uuid]=n),n}};Sg=0,lh=new H,ze=class i extends fi{constructor(t=i.DEFAULT_IMAGE,e=i.DEFAULT_MAPPING,n=qn,s=qn,r=ke,o=$n,a=Jn,c=Pn,l=i.DEFAULT_ANISOTROPY,h=Vi){super(),this.isTexture=!0,Object.defineProperty(this,"id",{value:Sg++}),this.uuid=yi(),this.name="",this.source=new vr(t),this.mipmaps=[],this.mapping=e,this.channel=0,this.wrapS=n,this.wrapT=s,this.magFilter=r,this.minFilter=o,this.anisotropy=l,this.format=a,this.internalFormat=null,this.type=c,this.offset=new Kt(0,0),this.repeat=new Kt(1,1),this.center=new Kt(0,0),this.rotation=0,this.matrixAutoUpdate=!0,this.matrix=new kt,this.generateMipmaps=!0,this.mipmapsAutoUpdate=!0,this.premultiplyAlpha=!1,this.flipY=!0,this.unpackAlignment=4,this.colorSpace=h,this.userData={},this.updateRanges=[],this.version=0,this.onUpdate=null,this.renderTarget=null,this.isRenderTargetTexture=!1,this.isArrayTexture=!!(t&&t.depth&&t.depth>1),this.pmremVersion=0,this.isPMREMTexture=!1,this.normalized=!1}get width(){return this.source.getSize(lh).x}get height(){return this.source.getSize(lh).y}get depth(){return this.source.getSize(lh).z}get image(){return this.source.data}set image(t){this.source.data=t}updateMatrix(){this.matrix.setUvTransform(this.offset.x,this.offset.y,this.repeat.x,this.repeat.y,this.rotation,this.center.x,this.center.y)}addUpdateRange(t,e){this.updateRanges.push({start:t,count:e})}clearUpdateRanges(){this.updateRanges.length=0}clone(){return new this.constructor().copy(this)}copy(t){return this.name=t.name,this.source=t.source,this.mipmaps=t.mipmaps.slice(0),this.mapping=t.mapping,this.channel=t.channel,this.wrapS=t.wrapS,this.wrapT=t.wrapT,this.magFilter=t.magFilter,this.minFilter=t.minFilter,this.anisotropy=t.anisotropy,this.format=t.format,this.internalFormat=t.internalFormat,this.type=t.type,this.normalized=t.normalized,this.offset.copy(t.offset),this.repeat.copy(t.repeat),this.center.copy(t.center),this.rotation=t.rotation,this.matrixAutoUpdate=t.matrixAutoUpdate,this.matrix.copy(t.matrix),this.generateMipmaps=t.generateMipmaps,this.mipmapsAutoUpdate=t.mipmapsAutoUpdate,this.premultiplyAlpha=t.premultiplyAlpha,this.flipY=t.flipY,this.unpackAlignment=t.unpackAlignment,this.colorSpace=t.colorSpace,this.renderTarget=t.renderTarget,this.isRenderTargetTexture=t.isRenderTargetTexture,this.isPMREMTexture=t.isPMREMTexture,this.isArrayTexture=t.isArrayTexture,this.userData=JSON.parse(JSON.stringify(t.userData)),this.needsUpdate=!0,this}setValues(t){for(let e in t){let n=t[e];if(n===void 0){Pt(`Texture.setValues(): parameter '${e}' has value of undefined.`);continue}let s=this[e];if(s===void 0){Pt(`Texture.setValues(): property '${e}' does not exist.`);continue}s&&n&&s.isVector2&&n.isVector2||s&&n&&s.isVector3&&n.isVector3||s&&n&&s.isMatrix3&&n.isMatrix3?s.copy(n):this[e]=n}}toJSON(t){let e=t===void 0||typeof t=="string";if(!e&&t.textures[this.uuid]!==void 0)return t.textures[this.uuid];let n={metadata:{version:4.7,type:"Texture",generator:"Texture.toJSON"},uuid:this.uuid,name:this.name,image:this.source.toJSON(t).uuid,mapping:this.mapping,channel:this.channel,repeat:[this.repeat.x,this.repeat.y],offset:[this.offset.x,this.offset.y],center:[this.center.x,this.center.y],rotation:this.rotation,wrap:[this.wrapS,this.wrapT],format:this.format,internalFormat:this.internalFormat,type:this.type,normalized:this.normalized,colorSpace:this.colorSpace,minFilter:this.minFilter,magFilter:this.magFilter,anisotropy:this.anisotropy,flipY:this.flipY,generateMipmaps:this.generateMipmaps,mipmapsAutoUpdate:this.mipmapsAutoUpdate,premultiplyAlpha:this.premultiplyAlpha,unpackAlignment:this.unpackAlignment};return Object.keys(this.userData).length>0&&(n.userData=this.userData),e||(t.textures[this.uuid]=n),n}dispose(){this.dispatchEvent({type:"dispose"})}transformUv(t){if(this.mapping!==eu)return t;if(t.applyMatrix3(this.matrix),t.x<0||t.x>1)switch(this.wrapS){case as:t.x=t.x-Math.floor(t.x);break;case qn:t.x=t.x<0?0:1;break;case gr:Math.abs(Math.floor(t.x)%2)===1?t.x=Math.ceil(t.x)-t.x:t.x=t.x-Math.floor(t.x);break}if(t.y<0||t.y>1)switch(this.wrapT){case as:t.y=t.y-Math.floor(t.y);break;case qn:t.y=t.y<0?0:1;break;case gr:Math.abs(Math.floor(t.y)%2)===1?t.y=Math.ceil(t.y)-t.y:t.y=t.y-Math.floor(t.y);break}return this.flipY&&(t.y=1-t.y),t}set needsUpdate(t){t===!0&&(this.version++,this.source.needsUpdate=!0)}set needsPMREMUpdate(t){t===!0&&this.pmremVersion++}};ze.DEFAULT_IMAGE=null;ze.DEFAULT_MAPPING=eu;ze.DEFAULT_ANISOTROPY=1;wu=class wu{constructor(t=0,e=0,n=0,s=1){this.x=t,this.y=e,this.z=n,this.w=s}get width(){return this.z}set width(t){this.z=t}get height(){return this.w}set height(t){this.w=t}set(t,e,n,s){return this.x=t,this.y=e,this.z=n,this.w=s,this}setScalar(t){return this.x=t,this.y=t,this.z=t,this.w=t,this}setX(t){return this.x=t,this}setY(t){return this.y=t,this}setZ(t){return this.z=t,this}setW(t){return this.w=t,this}setComponent(t,e){switch(t){case 0:this.x=e;break;case 1:this.y=e;break;case 2:this.z=e;break;case 3:this.w=e;break;default:throw new Error("THREE.Vector4: index is out of range: "+t)}return this}getComponent(t){switch(t){case 0:return this.x;case 1:return this.y;case 2:return this.z;case 3:return this.w;default:throw new Error("THREE.Vector4: index is out of range: "+t)}}clone(){return new this.constructor(this.x,this.y,this.z,this.w)}copy(t){return this.x=t.x,this.y=t.y,this.z=t.z,this.w=t.w!==void 0?t.w:1,this}add(t){return this.x+=t.x,this.y+=t.y,this.z+=t.z,this.w+=t.w,this}addScalar(t){return this.x+=t,this.y+=t,this.z+=t,this.w+=t,this}addVectors(t,e){return this.x=t.x+e.x,this.y=t.y+e.y,this.z=t.z+e.z,this.w=t.w+e.w,this}addScaledVector(t,e){return this.x+=t.x*e,this.y+=t.y*e,this.z+=t.z*e,this.w+=t.w*e,this}sub(t){return this.x-=t.x,this.y-=t.y,this.z-=t.z,this.w-=t.w,this}subScalar(t){return this.x-=t,this.y-=t,this.z-=t,this.w-=t,this}subVectors(t,e){return this.x=t.x-e.x,this.y=t.y-e.y,this.z=t.z-e.z,this.w=t.w-e.w,this}multiply(t){return this.x*=t.x,this.y*=t.y,this.z*=t.z,this.w*=t.w,this}multiplyScalar(t){return this.x*=t,this.y*=t,this.z*=t,this.w*=t,this}applyMatrix4(t){let e=this.x,n=this.y,s=this.z,r=this.w,o=t.elements;return this.x=o[0]*e+o[4]*n+o[8]*s+o[12]*r,this.y=o[1]*e+o[5]*n+o[9]*s+o[13]*r,this.z=o[2]*e+o[6]*n+o[10]*s+o[14]*r,this.w=o[3]*e+o[7]*n+o[11]*s+o[15]*r,this}divide(t){return this.x/=t.x,this.y/=t.y,this.z/=t.z,this.w/=t.w,this}divideScalar(t){return this.multiplyScalar(1/t)}setAxisAngleFromQuaternion(t){this.w=2*Math.acos(t.w);let e=Math.sqrt(1-t.w*t.w);return e<1e-4?(this.x=1,this.y=0,this.z=0):(this.x=t.x/e,this.y=t.y/e,this.z=t.z/e),this}setAxisAngleFromRotationMatrix(t){let e,n,s,r,c=t.elements,l=c[0],h=c[4],d=c[8],u=c[1],f=c[5],m=c[9],y=c[2],p=c[6],g=c[10];if(Math.abs(h-u)<.01&&Math.abs(d-y)<.01&&Math.abs(m-p)<.01){if(Math.abs(h+u)<.1&&Math.abs(d+y)<.1&&Math.abs(m+p)<.1&&Math.abs(l+f+g-3)<.1)return this.set(1,0,0,0),this;e=Math.PI;let M=(l+1)/2,v=(f+1)/2,E=(g+1)/2,w=(h+u)/4,_=(d+y)/4,b=(m+p)/4;return M>v&&M>E?M<.01?(n=0,s=.707106781,r=.707106781):(n=Math.sqrt(M),s=w/n,r=_/n):v>E?v<.01?(n=.707106781,s=0,r=.707106781):(s=Math.sqrt(v),n=w/s,r=b/s):E<.01?(n=.707106781,s=.707106781,r=0):(r=Math.sqrt(E),n=_/r,s=b/r),this.set(n,s,r,e),this}let x=Math.sqrt((p-m)*(p-m)+(d-y)*(d-y)+(u-h)*(u-h));return Math.abs(x)<.001&&(x=1),this.x=(p-m)/x,this.y=(d-y)/x,this.z=(u-h)/x,this.w=Math.acos((l+f+g-1)/2),this}setFromMatrixPosition(t){let e=t.elements;return this.x=e[12],this.y=e[13],this.z=e[14],this.w=e[15],this}min(t){return this.x=Math.min(this.x,t.x),this.y=Math.min(this.y,t.y),this.z=Math.min(this.z,t.z),this.w=Math.min(this.w,t.w),this}max(t){return this.x=Math.max(this.x,t.x),this.y=Math.max(this.y,t.y),this.z=Math.max(this.z,t.z),this.w=Math.max(this.w,t.w),this}clamp(t,e){return this.x=Jt(this.x,t.x,e.x),this.y=Jt(this.y,t.y,e.y),this.z=Jt(this.z,t.z,e.z),this.w=Jt(this.w,t.w,e.w),this}clampScalar(t,e){return this.x=Jt(this.x,t,e),this.y=Jt(this.y,t,e),this.z=Jt(this.z,t,e),this.w=Jt(this.w,t,e),this}clampLength(t,e){let n=this.length();return this.divideScalar(n||1).multiplyScalar(Jt(n,t,e))}floor(){return this.x=Math.floor(this.x),this.y=Math.floor(this.y),this.z=Math.floor(this.z),this.w=Math.floor(this.w),this}ceil(){return this.x=Math.ceil(this.x),this.y=Math.ceil(this.y),this.z=Math.ceil(this.z),this.w=Math.ceil(this.w),this}round(){return this.x=Math.round(this.x),this.y=Math.round(this.y),this.z=Math.round(this.z),this.w=Math.round(this.w),this}roundToZero(){return this.x=Math.trunc(this.x),this.y=Math.trunc(this.y),this.z=Math.trunc(this.z),this.w=Math.trunc(this.w),this}negate(){return this.x=-this.x,this.y=-this.y,this.z=-this.z,this.w=-this.w,this}dot(t){return this.x*t.x+this.y*t.y+this.z*t.z+this.w*t.w}lengthSq(){return this.x*this.x+this.y*this.y+this.z*this.z+this.w*this.w}length(){return Math.sqrt(this.x*this.x+this.y*this.y+this.z*this.z+this.w*this.w)}manhattanLength(){return Math.abs(this.x)+Math.abs(this.y)+Math.abs(this.z)+Math.abs(this.w)}normalize(){return this.divideScalar(this.length()||1)}setLength(t){return this.normalize().multiplyScalar(t)}lerp(t,e){return this.x+=(t.x-this.x)*e,this.y+=(t.y-this.y)*e,this.z+=(t.z-this.z)*e,this.w+=(t.w-this.w)*e,this}lerpVectors(t,e,n){return this.x=t.x+(e.x-t.x)*n,this.y=t.y+(e.y-t.y)*n,this.z=t.z+(e.z-t.z)*n,this.w=t.w+(e.w-t.w)*n,this}equals(t){return t.x===this.x&&t.y===this.y&&t.z===this.z&&t.w===this.w}fromArray(t,e=0){return this.x=t[e],this.y=t[e+1],this.z=t[e+2],this.w=t[e+3],this}toArray(t=[],e=0){return t[e]=this.x,t[e+1]=this.y,t[e+2]=this.z,t[e+3]=this.w,t}fromBufferAttribute(t,e){return this.x=t.getX(e),this.y=t.getY(e),this.z=t.getZ(e),this.w=t.getW(e),this}random(){return this.x=Math.random(),this.y=Math.random(),this.z=Math.random(),this.w=Math.random(),this}*[Symbol.iterator](){yield this.x,yield this.y,yield this.z,yield this.w}};wu.prototype.isVector4=!0;le=wu,uc=class extends fi{constructor(t=1,e=1,n={}){super(),n=Object.assign({generateMipmaps:!1,internalFormat:null,minFilter:ke,depthBuffer:!0,stencilBuffer:!1,resolveColorBuffer:!0,resolveDepthBuffer:!0,resolveStencilBuffer:!0,storeMultisampledColorBuffer:!0,storeMultisampledDepthBuffer:!0,storeMultisampledStencilBuffer:!0,depthTexture:null,samples:0,count:1,depth:1,multiview:!1,useArrayDepthTexture:!1},n),this.isRenderTarget=!0,this.width=t,this.height=e,this.depth=n.depth,this.scissor=new le(0,0,t,e),this.scissorTest=!1,this.viewport=new le(0,0,t,e),this.textures=[];let s=n.count;for(let r=0;r<s;r++)this.textures[r]=new ze({width:t,height:e,depth:n.depth}),this.textures[r].isRenderTargetTexture=!0,this.textures[r].renderTarget=this;this._setTextureOptions(n),this.depthBuffer=n.depthBuffer,this.stencilBuffer=n.stencilBuffer,this.resolveColorBuffer=n.resolveColorBuffer,this.resolveDepthBuffer=n.resolveDepthBuffer,this.resolveStencilBuffer=n.resolveStencilBuffer,this.storeMultisampledColorBuffer=n.storeMultisampledColorBuffer,this.storeMultisampledDepthBuffer=n.storeMultisampledDepthBuffer,this.storeMultisampledStencilBuffer=n.storeMultisampledStencilBuffer,this._depthTexture=null,this.depthTexture=n.depthTexture,this.samples=n.samples,this.multiview=n.multiview,this.useArrayDepthTexture=n.useArrayDepthTexture}_setTextureOptions(t={}){let e={minFilter:ke,generateMipmaps:!1,flipY:!1,internalFormat:null};t.mapping!==void 0&&(e.mapping=t.mapping),t.wrapS!==void 0&&(e.wrapS=t.wrapS),t.wrapT!==void 0&&(e.wrapT=t.wrapT),t.wrapR!==void 0&&(e.wrapR=t.wrapR),t.magFilter!==void 0&&(e.magFilter=t.magFilter),t.minFilter!==void 0&&(e.minFilter=t.minFilter),t.format!==void 0&&(e.format=t.format),t.type!==void 0&&(e.type=t.type),t.anisotropy!==void 0&&(e.anisotropy=t.anisotropy),t.colorSpace!==void 0&&(e.colorSpace=t.colorSpace),t.flipY!==void 0&&(e.flipY=t.flipY),t.generateMipmaps!==void 0&&(e.generateMipmaps=t.generateMipmaps),t.mipmapsAutoUpdate!==void 0&&(e.mipmapsAutoUpdate=t.mipmapsAutoUpdate),t.internalFormat!==void 0&&(e.internalFormat=t.internalFormat);for(let n=0;n<this.textures.length;n++)this.textures[n].setValues(e)}get texture(){return this.textures[0]}set texture(t){this.textures[0]=t}set depthTexture(t){this._depthTexture!==null&&this._depthTexture.renderTarget===this&&(this._depthTexture.renderTarget=null),t!==null&&t.renderTarget===null&&(t.renderTarget=this),this._depthTexture=t}get depthTexture(){return this._depthTexture}setSize(t,e,n=1){if(this.width!==t||this.height!==e||this.depth!==n){this.width=t,this.height=e,this.depth=n;for(let s=0,r=this.textures.length;s<r;s++)this.textures[s].image.width=t,this.textures[s].image.height=e,this.textures[s].image.depth=n,this.textures[s].isData3DTexture!==!0&&(this.textures[s].isArrayTexture=this.textures[s].image.depth>1);this.dispose()}this.viewport.set(0,0,t,e),this.scissor.set(0,0,t,e)}clone(){return new this.constructor().copy(this)}copy(t){this.width=t.width,this.height=t.height,this.depth=t.depth,this.scissor.copy(t.scissor),this.scissorTest=t.scissorTest,this.viewport.copy(t.viewport),this.textures.length=0;for(let e=0,n=t.textures.length;e<n;e++){this.textures[e]=t.textures[e].clone(),this.textures[e].isRenderTargetTexture=!0,this.textures[e].renderTarget=this;let s=Object.assign({},t.textures[e].image);this.textures[e].source=new vr(s)}if(this.depthBuffer=t.depthBuffer,this.stencilBuffer=t.stencilBuffer,this.resolveColorBuffer=t.resolveColorBuffer,this.resolveDepthBuffer=t.resolveDepthBuffer,this.resolveStencilBuffer=t.resolveStencilBuffer,this.storeMultisampledColorBuffer=t.storeMultisampledColorBuffer,this.storeMultisampledDepthBuffer=t.storeMultisampledDepthBuffer,this.storeMultisampledStencilBuffer=t.storeMultisampledStencilBuffer,t.depthTexture!==null)if(t.depthTexture.renderTarget===t){let e=t.depthTexture.clone();e.renderTarget=null,this.depthTexture=e}else this.depthTexture=t.depthTexture;else this.depthTexture=null;return this.samples=t.samples,this.multiview=t.multiview,this.useArrayDepthTexture=t.useArrayDepthTexture,this}dispose(){this.dispatchEvent({type:"dispose"})}},On=class extends uc{constructor(t=1,e=1,n={}){super(t,e,n),this.isWebGLRenderTarget=!0}},go=class extends ze{constructor(t=null,e=1,n=1,s=1){super(null),this.isDataArrayTexture=!0,this.image={data:t,width:e,height:n,depth:s},this.magFilter=Le,this.minFilter=Le,this.wrapR=qn,this.generateMipmaps=!1,this.flipY=!1,this.unpackAlignment=1,this.layerUpdates=new Set}copy(t){return super.copy(t),this.wrapR=t.wrapR,this}addLayerUpdate(t){this.layerUpdates.add(t)}clearLayerUpdates(){this.layerUpdates.clear()}},dc=class extends ze{constructor(t=null,e=1,n=1,s=1){super(null),this.isData3DTexture=!0,this.image={data:t,width:e,height:n,depth:s},this.magFilter=Le,this.minFilter=Le,this.wrapR=qn,this.generateMipmaps=!1,this.flipY=!1,this.unpackAlignment=1}copy(t){return super.copy(t),this.wrapR=t.wrapR,this}},Ac=class Ac{constructor(t,e,n,s,r,o,a,c,l,h,d,u,f,m,y,p){this.elements=[1,0,0,0,0,1,0,0,0,0,1,0,0,0,0,1],t!==void 0&&this.set(t,e,n,s,r,o,a,c,l,h,d,u,f,m,y,p)}set(t,e,n,s,r,o,a,c,l,h,d,u,f,m,y,p){let g=this.elements;return g[0]=t,g[4]=e,g[8]=n,g[12]=s,g[1]=r,g[5]=o,g[9]=a,g[13]=c,g[2]=l,g[6]=h,g[10]=d,g[14]=u,g[3]=f,g[7]=m,g[11]=y,g[15]=p,this}identity(){return this.set(1,0,0,0,0,1,0,0,0,0,1,0,0,0,0,1),this}clone(){return new Ac().fromArray(this.elements)}copy(t){let e=this.elements,n=t.elements;return e[0]=n[0],e[1]=n[1],e[2]=n[2],e[3]=n[3],e[4]=n[4],e[5]=n[5],e[6]=n[6],e[7]=n[7],e[8]=n[8],e[9]=n[9],e[10]=n[10],e[11]=n[11],e[12]=n[12],e[13]=n[13],e[14]=n[14],e[15]=n[15],this}copyPosition(t){let e=this.elements,n=t.elements;return e[12]=n[12],e[13]=n[13],e[14]=n[14],this}setFromMatrix3(t){let e=t.elements;return this.set(e[0],e[3],e[6],0,e[1],e[4],e[7],0,e[2],e[5],e[8],0,0,0,0,1),this}extractBasis(t,e,n){return this.determinantAffine()===0?(t.set(1,0,0),e.set(0,1,0),n.set(0,0,1),this):(t.setFromMatrixColumn(this,0),e.setFromMatrixColumn(this,1),n.setFromMatrixColumn(this,2),this)}makeBasis(t,e,n){return this.set(t.x,e.x,n.x,0,t.y,e.y,n.y,0,t.z,e.z,n.z,0,0,0,0,1),this}extractRotation(t){if(t.determinantAffine()===0)return this.identity();let e=this.elements,n=t.elements,s=1/er.setFromMatrixColumn(t,0).length(),r=1/er.setFromMatrixColumn(t,1).length(),o=1/er.setFromMatrixColumn(t,2).length();return e[0]=n[0]*s,e[1]=n[1]*s,e[2]=n[2]*s,e[3]=0,e[4]=n[4]*r,e[5]=n[5]*r,e[6]=n[6]*r,e[7]=0,e[8]=n[8]*o,e[9]=n[9]*o,e[10]=n[10]*o,e[11]=0,e[12]=0,e[13]=0,e[14]=0,e[15]=1,this}makeRotationFromEuler(t){let e=this.elements,n=t.x,s=t.y,r=t.z,o=Math.cos(n),a=Math.sin(n),c=Math.cos(s),l=Math.sin(s),h=Math.cos(r),d=Math.sin(r);if(t.order==="XYZ"){let u=o*h,f=o*d,m=a*h,y=a*d;e[0]=c*h,e[4]=-c*d,e[8]=l,e[1]=f+m*l,e[5]=u-y*l,e[9]=-a*c,e[2]=y-u*l,e[6]=m+f*l,e[10]=o*c}else if(t.order==="YXZ"){let u=c*h,f=c*d,m=l*h,y=l*d;e[0]=u+y*a,e[4]=m*a-f,e[8]=o*l,e[1]=o*d,e[5]=o*h,e[9]=-a,e[2]=f*a-m,e[6]=y+u*a,e[10]=o*c}else if(t.order==="ZXY"){let u=c*h,f=c*d,m=l*h,y=l*d;e[0]=u-y*a,e[4]=-o*d,e[8]=m+f*a,e[1]=f+m*a,e[5]=o*h,e[9]=y-u*a,e[2]=-o*l,e[6]=a,e[10]=o*c}else if(t.order==="ZYX"){let u=o*h,f=o*d,m=a*h,y=a*d;e[0]=c*h,e[4]=m*l-f,e[8]=u*l+y,e[1]=c*d,e[5]=y*l+u,e[9]=f*l-m,e[2]=-l,e[6]=a*c,e[10]=o*c}else if(t.order==="YZX"){let u=o*c,f=o*l,m=a*c,y=a*l;e[0]=c*h,e[4]=y-u*d,e[8]=m*d+f,e[1]=d,e[5]=o*h,e[9]=-a*h,e[2]=-l*h,e[6]=f*d+m,e[10]=u-y*d}else if(t.order==="XZY"){let u=o*c,f=o*l,m=a*c,y=a*l;e[0]=c*h,e[4]=-d,e[8]=l*h,e[1]=u*d+y,e[5]=o*h,e[9]=f*d-m,e[2]=m*d-f,e[6]=a*h,e[10]=y*d+u}return e[3]=0,e[7]=0,e[11]=0,e[12]=0,e[13]=0,e[14]=0,e[15]=1,this}makeRotationFromQuaternion(t){return this.compose(Tg,t,wg)}lookAt(t,e,n){let s=this.elements;return Nn.subVectors(t,e),Nn.lengthSq()===0&&(Nn.z=1),Nn.normalize(),ts.crossVectors(n,Nn),ts.lengthSq()===0&&(Math.abs(n.z)===1?Nn.x+=1e-4:Nn.z+=1e-4,Nn.normalize(),ts.crossVectors(n,Nn)),ts.normalize(),Pa.crossVectors(Nn,ts),s[0]=ts.x,s[4]=Pa.x,s[8]=Nn.x,s[1]=ts.y,s[5]=Pa.y,s[9]=Nn.y,s[2]=ts.z,s[6]=Pa.z,s[10]=Nn.z,this}multiply(t){return this.multiplyMatrices(this,t)}premultiply(t){return this.multiplyMatrices(t,this)}multiplyMatrices(t,e){let n=t.elements,s=e.elements,r=this.elements,o=n[0],a=n[4],c=n[8],l=n[12],h=n[1],d=n[5],u=n[9],f=n[13],m=n[2],y=n[6],p=n[10],g=n[14],x=n[3],M=n[7],v=n[11],E=n[15],w=s[0],_=s[4],b=s[8],P=s[12],C=s[1],L=s[5],D=s[9],I=s[13],A=s[2],U=s[6],O=s[10],B=s[14],$=s[3],z=s[7],V=s[11],Z=s[15];return r[0]=o*w+a*C+c*A+l*$,r[4]=o*_+a*L+c*U+l*z,r[8]=o*b+a*D+c*O+l*V,r[12]=o*P+a*I+c*B+l*Z,r[1]=h*w+d*C+u*A+f*$,r[5]=h*_+d*L+u*U+f*z,r[9]=h*b+d*D+u*O+f*V,r[13]=h*P+d*I+u*B+f*Z,r[2]=m*w+y*C+p*A+g*$,r[6]=m*_+y*L+p*U+g*z,r[10]=m*b+y*D+p*O+g*V,r[14]=m*P+y*I+p*B+g*Z,r[3]=x*w+M*C+v*A+E*$,r[7]=x*_+M*L+v*U+E*z,r[11]=x*b+M*D+v*O+E*V,r[15]=x*P+M*I+v*B+E*Z,this}multiplyScalar(t){let e=this.elements;return e[0]*=t,e[4]*=t,e[8]*=t,e[12]*=t,e[1]*=t,e[5]*=t,e[9]*=t,e[13]*=t,e[2]*=t,e[6]*=t,e[10]*=t,e[14]*=t,e[3]*=t,e[7]*=t,e[11]*=t,e[15]*=t,this}determinant(){let t=this.elements,e=t[0],n=t[4],s=t[8],r=t[12],o=t[1],a=t[5],c=t[9],l=t[13],h=t[2],d=t[6],u=t[10],f=t[14],m=t[3],y=t[7],p=t[11],g=t[15],x=c*f-l*u,M=a*f-l*d,v=a*u-c*d,E=o*f-l*h,w=o*u-c*h,_=o*d-a*h;return e*(y*x-p*M+g*v)-n*(m*x-p*E+g*w)+s*(m*M-y*E+g*_)-r*(m*v-y*w+p*_)}determinantAffine(){let t=this.elements,e=t[0],n=t[4],s=t[8],r=t[1],o=t[5],a=t[9],c=t[2],l=t[6],h=t[10];return e*(o*h-a*l)-n*(r*h-a*c)+s*(r*l-o*c)}transpose(){let t=this.elements,e;return e=t[1],t[1]=t[4],t[4]=e,e=t[2],t[2]=t[8],t[8]=e,e=t[6],t[6]=t[9],t[9]=e,e=t[3],t[3]=t[12],t[12]=e,e=t[7],t[7]=t[13],t[13]=e,e=t[11],t[11]=t[14],t[14]=e,this}setPosition(t,e,n){let s=this.elements;return t.isVector3?(s[12]=t.x,s[13]=t.y,s[14]=t.z):(s[12]=t,s[13]=e,s[14]=n),this}invert(){let t=this.elements,e=t[0],n=t[1],s=t[2],r=t[3],o=t[4],a=t[5],c=t[6],l=t[7],h=t[8],d=t[9],u=t[10],f=t[11],m=t[12],y=t[13],p=t[14],g=t[15],x=e*a-n*o,M=e*c-s*o,v=e*l-r*o,E=n*c-s*a,w=n*l-r*a,_=s*l-r*c,b=h*y-d*m,P=h*p-u*m,C=h*g-f*m,L=d*p-u*y,D=d*g-f*y,I=u*g-f*p,A=x*I-M*D+v*L+E*C-w*P+_*b;if(A===0)return this.set(0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0);let U=1/A;return t[0]=(a*I-c*D+l*L)*U,t[1]=(s*D-n*I-r*L)*U,t[2]=(y*_-p*w+g*E)*U,t[3]=(u*w-d*_-f*E)*U,t[4]=(c*C-o*I-l*P)*U,t[5]=(e*I-s*C+r*P)*U,t[6]=(p*v-m*_-g*M)*U,t[7]=(h*_-u*v+f*M)*U,t[8]=(o*D-a*C+l*b)*U,t[9]=(n*C-e*D-r*b)*U,t[10]=(m*w-y*v+g*x)*U,t[11]=(d*v-h*w-f*x)*U,t[12]=(a*P-o*L-c*b)*U,t[13]=(e*L-n*P+s*b)*U,t[14]=(y*M-m*E-p*x)*U,t[15]=(h*E-d*M+u*x)*U,this}scale(t){let e=this.elements,n=t.x,s=t.y,r=t.z;return e[0]*=n,e[4]*=s,e[8]*=r,e[1]*=n,e[5]*=s,e[9]*=r,e[2]*=n,e[6]*=s,e[10]*=r,e[3]*=n,e[7]*=s,e[11]*=r,this}getMaxScaleOnAxis(){let t=this.elements,e=t[0]*t[0]+t[1]*t[1]+t[2]*t[2],n=t[4]*t[4]+t[5]*t[5]+t[6]*t[6],s=t[8]*t[8]+t[9]*t[9]+t[10]*t[10];return Math.sqrt(Math.max(e,n,s))}makeTranslation(t,e,n){return t.isVector3?this.set(1,0,0,t.x,0,1,0,t.y,0,0,1,t.z,0,0,0,1):this.set(1,0,0,t,0,1,0,e,0,0,1,n,0,0,0,1),this}makeRotationX(t){let e=Math.cos(t),n=Math.sin(t);return this.set(1,0,0,0,0,e,-n,0,0,n,e,0,0,0,0,1),this}makeRotationY(t){let e=Math.cos(t),n=Math.sin(t);return this.set(e,0,n,0,0,1,0,0,-n,0,e,0,0,0,0,1),this}makeRotationZ(t){let e=Math.cos(t),n=Math.sin(t);return this.set(e,-n,0,0,n,e,0,0,0,0,1,0,0,0,0,1),this}makeRotationAxis(t,e){let n=Math.cos(e),s=Math.sin(e),r=1-n,o=t.x,a=t.y,c=t.z,l=r*o,h=r*a;return this.set(l*o+n,l*a-s*c,l*c+s*a,0,l*a+s*c,h*a+n,h*c-s*o,0,l*c-s*a,h*c+s*o,r*c*c+n,0,0,0,0,1),this}makeScale(t,e,n){return this.set(t,0,0,0,0,e,0,0,0,0,n,0,0,0,0,1),this}makeShear(t,e,n,s,r,o){return this.set(1,n,r,0,t,1,o,0,e,s,1,0,0,0,0,1),this}compose(t,e,n){let s=this.elements,r=e._x,o=e._y,a=e._z,c=e._w,l=r+r,h=o+o,d=a+a,u=r*l,f=r*h,m=r*d,y=o*h,p=o*d,g=a*d,x=c*l,M=c*h,v=c*d,E=n.x,w=n.y,_=n.z;return s[0]=(1-(y+g))*E,s[1]=(f+v)*E,s[2]=(m-M)*E,s[3]=0,s[4]=(f-v)*w,s[5]=(1-(u+g))*w,s[6]=(p+x)*w,s[7]=0,s[8]=(m+M)*_,s[9]=(p-x)*_,s[10]=(1-(u+y))*_,s[11]=0,s[12]=t.x,s[13]=t.y,s[14]=t.z,s[15]=1,this}decompose(t,e,n){let s=this.elements;t.x=s[12],t.y=s[13],t.z=s[14];let r=this.determinantAffine();if(r===0)return n.set(1,1,1),e.identity(),this;let o=er.set(s[0],s[1],s[2]).length(),a=er.set(s[4],s[5],s[6]).length(),c=er.set(s[8],s[9],s[10]).length();r<0&&(o=-o),ii.copy(this);let l=1/o,h=1/a,d=1/c;return ii.elements[0]*=l,ii.elements[1]*=l,ii.elements[2]*=l,ii.elements[4]*=h,ii.elements[5]*=h,ii.elements[6]*=h,ii.elements[8]*=d,ii.elements[9]*=d,ii.elements[10]*=d,e.setFromRotationMatrix(ii),n.x=o,n.y=a,n.z=c,this}makePerspective(t,e,n,s,r,o,a=Yn,c=!1){let l=this.elements,h=2*r/(e-t),d=2*r/(n-s),u=(e+t)/(e-t),f=(n+s)/(n-s),m,y;if(c)m=r/(o-r),y=o*r/(o-r);else if(a===Yn)m=-(o+r)/(o-r),y=-2*o*r/(o-r);else if(a===xr)m=-o/(o-r),y=-o*r/(o-r);else throw new Error("THREE.Matrix4.makePerspective(): Invalid coordinate system: "+a);return l[0]=h,l[4]=0,l[8]=u,l[12]=0,l[1]=0,l[5]=d,l[9]=f,l[13]=0,l[2]=0,l[6]=0,l[10]=m,l[14]=y,l[3]=0,l[7]=0,l[11]=-1,l[15]=0,this}makeOrthographic(t,e,n,s,r,o,a=Yn,c=!1){let l=this.elements,h=2/(e-t),d=2/(n-s),u=-(e+t)/(e-t),f=-(n+s)/(n-s),m,y;if(c)m=1/(o-r),y=o/(o-r);else if(a===Yn)m=-2/(o-r),y=-(o+r)/(o-r);else if(a===xr)m=-1/(o-r),y=-r/(o-r);else throw new Error("THREE.Matrix4.makeOrthographic(): Invalid coordinate system: "+a);return l[0]=h,l[4]=0,l[8]=0,l[12]=u,l[1]=0,l[5]=d,l[9]=0,l[13]=f,l[2]=0,l[6]=0,l[10]=m,l[14]=y,l[3]=0,l[7]=0,l[11]=0,l[15]=1,this}equals(t){let e=this.elements,n=t.elements;for(let s=0;s<16;s++)if(e[s]!==n[s])return!1;return!0}fromArray(t,e=0){for(let n=0;n<16;n++)this.elements[n]=t[n+e];return this}toArray(t=[],e=0){let n=this.elements;return t[e]=n[0],t[e+1]=n[1],t[e+2]=n[2],t[e+3]=n[3],t[e+4]=n[4],t[e+5]=n[5],t[e+6]=n[6],t[e+7]=n[7],t[e+8]=n[8],t[e+9]=n[9],t[e+10]=n[10],t[e+11]=n[11],t[e+12]=n[12],t[e+13]=n[13],t[e+14]=n[14],t[e+15]=n[15],t}};Ac.prototype.isMatrix4=!0;Bt=Ac,er=new H,ii=new Bt,Tg=new H(0,0,0),wg=new H(1,1,1),ts=new H,Pa=new H,Nn=new H,xf=new Bt,_f=new Un,Ni=class i{constructor(t=0,e=0,n=0,s=i.DEFAULT_ORDER){this.isEuler=!0,this._x=t,this._y=e,this._z=n,this._order=s}get x(){return this._x}set x(t){this._x=t,this._onChangeCallback()}get y(){return this._y}set y(t){this._y=t,this._onChangeCallback()}get z(){return this._z}set z(t){this._z=t,this._onChangeCallback()}get order(){return this._order}set order(t){this._order=t,this._onChangeCallback()}set(t,e,n,s=this._order){return this._x=t,this._y=e,this._z=n,this._order=s,this._onChangeCallback(),this}clone(){return new this.constructor(this._x,this._y,this._z,this._order)}copy(t){return this._x=t._x,this._y=t._y,this._z=t._z,this._order=t._order,this._onChangeCallback(),this}setFromRotationMatrix(t,e=this._order,n=!0){let s=t.elements,r=s[0],o=s[4],a=s[8],c=s[1],l=s[5],h=s[9],d=s[2],u=s[6],f=s[10];switch(e){case"XYZ":this._y=Math.asin(Jt(a,-1,1)),Math.abs(a)<.9999999?(this._x=Math.atan2(-h,f),this._z=Math.atan2(-o,r)):(this._x=Math.atan2(u,l),this._z=0);break;case"YXZ":this._x=Math.asin(-Jt(h,-1,1)),Math.abs(h)<.9999999?(this._y=Math.atan2(a,f),this._z=Math.atan2(c,l)):(this._y=Math.atan2(-d,r),this._z=0);break;case"ZXY":this._x=Math.asin(Jt(u,-1,1)),Math.abs(u)<.9999999?(this._y=Math.atan2(-d,f),this._z=Math.atan2(-o,l)):(this._y=0,this._z=Math.atan2(c,r));break;case"ZYX":this._y=Math.asin(-Jt(d,-1,1)),Math.abs(d)<.9999999?(this._x=Math.atan2(u,f),this._z=Math.atan2(c,r)):(this._x=0,this._z=Math.atan2(-o,l));break;case"YZX":this._z=Math.asin(Jt(c,-1,1)),Math.abs(c)<.9999999?(this._x=Math.atan2(-h,l),this._y=Math.atan2(-d,r)):(this._x=0,this._y=Math.atan2(a,f));break;case"XZY":this._z=Math.asin(-Jt(o,-1,1)),Math.abs(o)<.9999999?(this._x=Math.atan2(u,l),this._y=Math.atan2(a,r)):(this._x=Math.atan2(-h,f),this._y=0);break;default:Pt("Euler: .setFromRotationMatrix() encountered an unknown order: "+e)}return this._order=e,n===!0&&this._onChangeCallback(),this}setFromQuaternion(t,e,n){return xf.makeRotationFromQuaternion(t),this.setFromRotationMatrix(xf,e,n)}setFromVector3(t,e=this._order){return this.set(t.x,t.y,t.z,e)}reorder(t){return _f.setFromEuler(this),this.setFromQuaternion(_f,t)}equals(t){return t._x===this._x&&t._y===this._y&&t._z===this._z&&t._order===this._order}fromArray(t){return this._x=t[0],this._y=t[1],this._z=t[2],t[3]!==void 0&&(this._order=t[3]),this._onChangeCallback(),this}toArray(t=[],e=0){return t[e]=this._x,t[e+1]=this._y,t[e+2]=this._z,t[e+3]=this._order,t}_onChange(t){return this._onChangeCallback=t,this}_onChangeCallback(){}*[Symbol.iterator](){yield this._x,yield this._y,yield this._z,yield this._order}};Ni.DEFAULT_ORDER="XYZ";xo=class{constructor(){this.mask=1}set(t){this.mask=(1<<t|0)>>>0}enable(t){this.mask|=1<<t|0}enableAll(){this.mask=-1}toggle(t){this.mask^=1<<t|0}disable(t){this.mask&=~(1<<t|0)}disableAll(){this.mask=0}test(t){return(this.mask&t.mask)!==0}isEnabled(t){return(this.mask&(1<<t|0))!==0}},Eg=0,yf=new H,nr=new Un,Ei=new Bt,Ia=new H,no=new H,Ag=new H,Rg=new Un,vf=new H(1,0,0),Mf=new H(0,1,0),bf=new H(0,0,1),Sf={type:"added"},Cg={type:"removed"},ir={type:"childadded",child:null},hh={type:"childremoved",child:null},Te=class i extends fi{constructor(){super(),this.isObject3D=!0,Object.defineProperty(this,"id",{value:Eg++}),this.uuid=yi(),this.name="",this.type="Object3D",this.parent=null,this.children=[],this.up=i.DEFAULT_UP.clone();let t=new H,e=new Ni,n=new Un,s=new H(1,1,1);function r(){n.setFromEuler(e,!1)}function o(){e.setFromQuaternion(n,void 0,!1)}e._onChange(r),n._onChange(o),Object.defineProperties(this,{position:{configurable:!0,enumerable:!0,value:t},rotation:{configurable:!0,enumerable:!0,value:e},quaternion:{configurable:!0,enumerable:!0,value:n},scale:{configurable:!0,enumerable:!0,value:s},modelViewMatrix:{value:new Bt},normalMatrix:{value:new kt}}),this.matrix=new Bt,this.matrixWorld=new Bt,this.matrixAutoUpdate=i.DEFAULT_MATRIX_AUTO_UPDATE,this.matrixWorldAutoUpdate=i.DEFAULT_MATRIX_WORLD_AUTO_UPDATE,this.matrixWorldNeedsUpdate=!1,this.layers=new xo,this.visible=!0,this.castShadow=!1,this.receiveShadow=!1,this.frustumCulled=!0,this.renderOrder=0,this.animations=[],this.customDepthMaterial=void 0,this.customDistanceMaterial=void 0,this.static=!1,this.userData={},this.pivot=null}onBeforeShadow(){}onAfterShadow(){}onBeforeRender(){}onAfterRender(){}applyMatrix4(t){this.matrixAutoUpdate&&this.updateMatrix(),this.matrix.premultiply(t),this.matrix.decompose(this.position,this.quaternion,this.scale),this.pivot!==null&&this.position.copy(this.pivot).applyMatrix4(this.matrix).sub(this.pivot)}applyQuaternion(t){return this.quaternion.premultiply(t),this}setRotationFromAxisAngle(t,e){this.quaternion.setFromAxisAngle(t,e)}setRotationFromEuler(t){this.quaternion.setFromEuler(t,!0)}setRotationFromMatrix(t){this.quaternion.setFromRotationMatrix(t)}setRotationFromQuaternion(t){this.quaternion.copy(t)}rotateOnAxis(t,e){return nr.setFromAxisAngle(t,e),this.quaternion.multiply(nr),this}rotateOnWorldAxis(t,e){return nr.setFromAxisAngle(t,e),this.quaternion.premultiply(nr),this}rotateX(t){return this.rotateOnAxis(vf,t)}rotateY(t){return this.rotateOnAxis(Mf,t)}rotateZ(t){return this.rotateOnAxis(bf,t)}translateOnAxis(t,e){return yf.copy(t).applyQuaternion(this.quaternion),this.position.add(yf.multiplyScalar(e)),this}translateX(t){return this.translateOnAxis(vf,t)}translateY(t){return this.translateOnAxis(Mf,t)}translateZ(t){return this.translateOnAxis(bf,t)}localToWorld(t){return this.updateWorldMatrix(!0,!1),t.applyMatrix4(this.matrixWorld)}worldToLocal(t){return this.updateWorldMatrix(!0,!1),t.applyMatrix4(Ei.copy(this.matrixWorld).invert())}lookAt(t,e,n){t.isVector3?Ia.copy(t):Ia.set(t,e,n);let s=this.parent;this.updateWorldMatrix(!0,!1),no.setFromMatrixPosition(this.matrixWorld),this.isCamera||this.isLight?Ei.lookAt(no,Ia,this.up):Ei.lookAt(Ia,no,this.up),this.quaternion.setFromRotationMatrix(Ei),s&&(Ei.extractRotation(s.matrixWorld),nr.setFromRotationMatrix(Ei),this.quaternion.premultiply(nr.invert()))}add(t){if(arguments.length>1){for(let e=0;e<arguments.length;e++)this.add(arguments[e]);return this}return t===this?(Ot("Object3D.add: object can't be added as a child of itself.",t),this):(t&&t.isObject3D?(t.removeFromParent(),t.parent=this,this.children.push(t),t.dispatchEvent(Sf),ir.child=t,this.dispatchEvent(ir),ir.child=null):Ot("Object3D.add: object not an instance of THREE.Object3D.",t),this)}remove(t){if(arguments.length>1){for(let n=0;n<arguments.length;n++)this.remove(arguments[n]);return this}let e=this.children.indexOf(t);return e!==-1&&(t.parent=null,this.children.splice(e,1),t.dispatchEvent(Cg),hh.child=t,this.dispatchEvent(hh),hh.child=null),this}removeFromParent(){let t=this.parent;return t!==null&&t.remove(this),this}clear(){return this.remove(...this.children)}attach(t){return this.updateWorldMatrix(!0,!1),Ei.copy(this.matrixWorld).invert(),t.parent!==null&&(t.parent.updateWorldMatrix(!0,!1),Ei.multiply(t.parent.matrixWorld)),t.applyMatrix4(Ei),t.removeFromParent(),t.parent=this,this.children.push(t),t.updateWorldMatrix(!1,!0),t.dispatchEvent(Sf),ir.child=t,this.dispatchEvent(ir),ir.child=null,this}getObjectById(t){return this.getObjectByProperty("id",t)}getObjectByName(t){return this.getObjectByProperty("name",t)}getObjectByProperty(t,e){if(this[t]===e)return this;for(let n=0,s=this.children.length;n<s;n++){let o=this.children[n].getObjectByProperty(t,e);if(o!==void 0)return o}}getObjectsByProperty(t,e,n=[]){this[t]===e&&n.push(this);let s=this.children;for(let r=0,o=s.length;r<o;r++)s[r].getObjectsByProperty(t,e,n);return n}getWorldPosition(t){return this.updateWorldMatrix(!0,!1),t.setFromMatrixPosition(this.matrixWorld)}getWorldQuaternion(t){return this.updateWorldMatrix(!0,!1),this.matrixWorld.decompose(no,t,Ag),t}getWorldScale(t){return this.updateWorldMatrix(!0,!1),this.matrixWorld.decompose(no,Rg,t),t}getWorldDirection(t){this.updateWorldMatrix(!0,!1);let e=this.matrixWorld.elements;return t.set(e[8],e[9],e[10]).normalize()}raycast(){}intersectsFrustum(){return!0}traverse(t){t(this);let e=this.children;for(let n=0,s=e.length;n<s;n++)e[n].traverse(t)}traverseVisible(t){if(this.visible===!1)return;t(this);let e=this.children;for(let n=0,s=e.length;n<s;n++)e[n].traverseVisible(t)}traverseAncestors(t){let e=this.parent;e!==null&&(t(e),e.traverseAncestors(t))}updateMatrix(){this.matrix.compose(this.position,this.quaternion,this.scale);let t=this.pivot;if(t!==null){let e=t.x,n=t.y,s=t.z,r=this.matrix.elements;r[12]+=e-r[0]*e-r[4]*n-r[8]*s,r[13]+=n-r[1]*e-r[5]*n-r[9]*s,r[14]+=s-r[2]*e-r[6]*n-r[10]*s}this.matrixWorldNeedsUpdate=!0}updateMatrixWorld(t){this.matrixAutoUpdate&&this.updateMatrix(),(this.matrixWorldNeedsUpdate||t)&&(this.matrixWorldAutoUpdate===!0&&(this.parent===null?this.matrixWorld.copy(this.matrix):this.matrixWorld.multiplyMatrices(this.parent.matrixWorld,this.matrix)),this.matrixWorldNeedsUpdate=!1,t=!0);let e=this.children;for(let n=0,s=e.length;n<s;n++)e[n].updateMatrixWorld(t)}updateWorldMatrix(t,e,n=!1){let s=this.parent;if(t===!0&&s!==null&&s.updateWorldMatrix(!0,!1),this.matrixAutoUpdate&&this.updateMatrix(),(this.matrixWorldNeedsUpdate||n)&&(this.matrixWorldAutoUpdate===!0&&(this.parent===null?this.matrixWorld.copy(this.matrix):this.matrixWorld.multiplyMatrices(this.parent.matrixWorld,this.matrix)),this.matrixWorldNeedsUpdate=!1,n=!0),e===!0){let r=this.children;for(let o=0,a=r.length;o<a;o++)r[o].updateWorldMatrix(!1,!0,n)}}toJSON(t){let e=t===void 0||typeof t=="string",n={};e&&(t={geometries:{},materials:{},textures:{},images:{},shapes:{},skeletons:{},animations:{},nodes:{}},n.metadata={version:4.7,type:"Object",generator:"Object3D.toJSON"});let s={};s.uuid=this.uuid,s.type=this.type,s.name=this.name,s.castShadow=this.castShadow,s.receiveShadow=this.receiveShadow,s.visible=this.visible,s.frustumCulled=this.frustumCulled,s.renderOrder=this.renderOrder,s.static=this.static,s.matrixAutoUpdate=this.matrixAutoUpdate,Object.keys(this.userData).length>0&&(s.userData=this.userData),s.layers=this.layers.mask,s.matrix=this.matrix.toArray(),s.up=this.up.toArray(),this.pivot!==null&&(s.pivot=this.pivot.toArray()),this.morphTargetDictionary!==void 0&&(s.morphTargetDictionary=Object.assign({},this.morphTargetDictionary)),this.morphTargetInfluences!==void 0&&(s.morphTargetInfluences=this.morphTargetInfluences.slice()),this.isInstancedMesh&&(s.type="InstancedMesh",s.count=this.count,s.instanceMatrix=this.instanceMatrix.toJSON(),this.instanceColor!==null&&(s.instanceColor=this.instanceColor.toJSON())),this.isBatchedMesh&&(s.type="BatchedMesh",s.perObjectFrustumCulled=this.perObjectFrustumCulled,s.sortObjects=this.sortObjects,s.drawRanges=this._drawRanges,s.reservedRanges=this._reservedRanges,s.geometryInfo=this._geometryInfo.map(a=>({...a,boundingBox:a.boundingBox?a.boundingBox.toJSON():void 0,boundingSphere:a.boundingSphere?a.boundingSphere.toJSON():void 0})),s.instanceInfo=this._instanceInfo.map(a=>({...a})),s.availableInstanceIds=this._availableInstanceIds.slice(),s.availableGeometryIds=this._availableGeometryIds.slice(),s.nextIndexStart=this._nextIndexStart,s.nextVertexStart=this._nextVertexStart,s.geometryCount=this._geometryCount,s.maxInstanceCount=this._maxInstanceCount,s.maxVertexCount=this._maxVertexCount,s.maxIndexCount=this._maxIndexCount,s.geometryInitialized=this._geometryInitialized,s.matricesTexture=this._matricesTexture.toJSON(t),s.indirectTexture=this._indirectTexture.toJSON(t),this._colorsTexture!==null&&(s.colorsTexture=this._colorsTexture.toJSON(t)),this.boundingSphere!==null&&(s.boundingSphere=this.boundingSphere.toJSON()),this.boundingBox!==null&&(s.boundingBox=this.boundingBox.toJSON()));function r(a,c){return a[c.uuid]===void 0&&(a[c.uuid]=c.toJSON(t)),c.uuid}if(this.isScene)this.background&&(this.background.isColor?s.background=this.background.toJSON():this.background.isTexture&&(s.background=this.background.toJSON(t).uuid)),this.environment&&this.environment.isTexture&&this.environment.isRenderTargetTexture!==!0&&(s.environment=this.environment.toJSON(t).uuid);else if(this.isMesh||this.isLine||this.isPoints){s.geometry=r(t.geometries,this.geometry);let a=this.geometry.parameters;if(a!==void 0&&a.shapes!==void 0){let c=a.shapes;if(Array.isArray(c))for(let l=0,h=c.length;l<h;l++){let d=c[l];r(t.shapes,d)}else r(t.shapes,c)}}if(this.isSkinnedMesh&&(s.bindMode=this.bindMode,s.bindMatrix=this.bindMatrix.toArray(),this.skeleton!==void 0&&(r(t.skeletons,this.skeleton),s.skeleton=this.skeleton.uuid)),this.material!==void 0)if(Array.isArray(this.material)){let a=[];for(let c=0,l=this.material.length;c<l;c++)a.push(r(t.materials,this.material[c]));s.material=a}else s.material=r(t.materials,this.material);if(this.children.length>0){s.children=[];for(let a=0;a<this.children.length;a++)s.children.push(this.children[a].toJSON(t).object)}if(this.animations.length>0){s.animations=[];for(let a=0;a<this.animations.length;a++){let c=this.animations[a];s.animations.push(r(t.animations,c))}}if(e){let a=o(t.geometries),c=o(t.materials),l=o(t.textures),h=o(t.images),d=o(t.shapes),u=o(t.skeletons),f=o(t.animations),m=o(t.nodes);a.length>0&&(n.geometries=a),c.length>0&&(n.materials=c),l.length>0&&(n.textures=l),h.length>0&&(n.images=h),d.length>0&&(n.shapes=d),u.length>0&&(n.skeletons=u),f.length>0&&(n.animations=f),m.length>0&&(n.nodes=m)}return n.object=s,n;function o(a){let c=[];for(let l in a){let h=a[l];delete h.metadata,c.push(h)}return c}}clone(t){return new this.constructor().copy(this,t)}copy(t,e=!0){if(this.name=t.name,this.up.copy(t.up),this.position.copy(t.position),this.rotation.order=t.rotation.order,this.quaternion.copy(t.quaternion),this.scale.copy(t.scale),this.pivot=t.pivot!==null?t.pivot.clone():null,this.matrix.copy(t.matrix),this.matrixWorld.copy(t.matrixWorld),this.matrixAutoUpdate=t.matrixAutoUpdate,this.matrixWorldAutoUpdate=t.matrixWorldAutoUpdate,this.matrixWorldNeedsUpdate=t.matrixWorldNeedsUpdate,this.layers.mask=t.layers.mask,this.visible=t.visible,this.castShadow=t.castShadow,this.receiveShadow=t.receiveShadow,this.frustumCulled=t.frustumCulled,this.renderOrder=t.renderOrder,this.static=t.static,this.animations=t.animations.slice(),this.userData=JSON.parse(JSON.stringify(t.userData)),e===!0)for(let n=0;n<t.children.length;n++){let s=t.children[n];this.add(s.clone())}return this}dispose(){this.dispatchEvent({type:"dispose"})}};Te.DEFAULT_UP=new H(0,1,0);Te.DEFAULT_MATRIX_AUTO_UPDATE=!0;Te.DEFAULT_MATRIX_WORLD_AUTO_UPDATE=!0;wn=class extends Te{constructor(){super(),this.isGroup=!0,this.type="Group"}},Pg={type:"move"},Mr=class{constructor(){this._targetRay=null,this._grip=null,this._hand=null}getHandSpace(){return this._hand===null&&(this._hand=new wn,this._hand.matrixAutoUpdate=!1,this._hand.visible=!1,this._hand.joints={},this._hand.inputState={pinching:!1}),this._hand}getTargetRaySpace(){return this._targetRay===null&&(this._targetRay=new wn,this._targetRay.matrixAutoUpdate=!1,this._targetRay.visible=!1,this._targetRay.hasLinearVelocity=!1,this._targetRay.linearVelocity=new H,this._targetRay.hasAngularVelocity=!1,this._targetRay.angularVelocity=new H),this._targetRay}getGripSpace(){return this._grip===null&&(this._grip=new wn,this._grip.matrixAutoUpdate=!1,this._grip.visible=!1,this._grip.hasLinearVelocity=!1,this._grip.linearVelocity=new H,this._grip.hasAngularVelocity=!1,this._grip.angularVelocity=new H,this._grip.eventsEnabled=!1),this._grip}dispatchEvent(t){return this._targetRay!==null&&this._targetRay.dispatchEvent(t),this._grip!==null&&this._grip.dispatchEvent(t),this._hand!==null&&this._hand.dispatchEvent(t),this}connect(t){if(t&&t.hand){let e=this._hand;if(e)for(let n of t.hand.values())this._getHandJoint(e,n)}return this.dispatchEvent({type:"connected",data:t}),this}disconnect(t){return this.dispatchEvent({type:"disconnected",data:t}),this._targetRay!==null&&(this._targetRay.visible=!1),this._grip!==null&&(this._grip.visible=!1),this._hand!==null&&(this._hand.visible=!1),this}update(t,e,n){let s=null,r=null,o=null,a=this._targetRay,c=this._grip,l=this._hand;if(t&&e.session.visibilityState!=="visible-blurred"){if(l&&t.hand){o=!0;for(let y of t.hand.values()){let p=e.getJointPose(y,n),g=this._getHandJoint(l,y);p!==null&&(g.matrix.fromArray(p.transform.matrix),g.matrix.decompose(g.position,g.quaternion,g.scale),g.matrixWorldNeedsUpdate=!0,g.jointRadius=p.radius),g.visible=p!==null}let h=l.joints["index-finger-tip"],d=l.joints["thumb-tip"],u=h.position.distanceTo(d.position),f=.02,m=.005;l.inputState.pinching&&u>f+m?(l.inputState.pinching=!1,this.dispatchEvent({type:"pinchend",handedness:t.handedness,target:this})):!l.inputState.pinching&&u<=f-m&&(l.inputState.pinching=!0,this.dispatchEvent({type:"pinchstart",handedness:t.handedness,target:this}))}else c!==null&&t.gripSpace&&(r=e.getPose(t.gripSpace,n),r!==null&&(c.matrix.fromArray(r.transform.matrix),c.matrix.decompose(c.position,c.quaternion,c.scale),c.matrixWorldNeedsUpdate=!0,r.linearVelocity?(c.hasLinearVelocity=!0,c.linearVelocity.copy(r.linearVelocity)):c.hasLinearVelocity=!1,r.angularVelocity?(c.hasAngularVelocity=!0,c.angularVelocity.copy(r.angularVelocity)):c.hasAngularVelocity=!1,c.eventsEnabled&&c.dispatchEvent({type:"gripUpdated",data:t,target:this})));a!==null&&(s=e.getPose(t.targetRaySpace,n),s===null&&r!==null&&(s=r),s!==null&&(a.matrix.fromArray(s.transform.matrix),a.matrix.decompose(a.position,a.quaternion,a.scale),a.matrixWorldNeedsUpdate=!0,s.linearVelocity?(a.hasLinearVelocity=!0,a.linearVelocity.copy(s.linearVelocity)):a.hasLinearVelocity=!1,s.angularVelocity?(a.hasAngularVelocity=!0,a.angularVelocity.copy(s.angularVelocity)):a.hasAngularVelocity=!1,this.dispatchEvent(Pg)))}return a!==null&&(a.visible=s!==null),c!==null&&(c.visible=r!==null),l!==null&&(l.visible=o!==null),this}_getHandJoint(t,e){if(t.joints[e.jointName]===void 0){let n=new wn;n.matrixAutoUpdate=!1,n.visible=!1,t.joints[e.jointName]=n,t.add(n)}return t.joints[e.jointName]}},Fp={aliceblue:15792383,antiquewhite:16444375,aqua:65535,aquamarine:8388564,azure:15794175,beige:16119260,bisque:16770244,black:0,blanchedalmond:16772045,blue:255,blueviolet:9055202,brown:10824234,burlywood:14596231,cadetblue:6266528,chartreuse:8388352,chocolate:13789470,coral:16744272,cornflowerblue:6591981,cornsilk:16775388,crimson:14423100,cyan:65535,darkblue:139,darkcyan:35723,darkgoldenrod:12092939,darkgray:11119017,darkgreen:25600,darkgrey:11119017,darkkhaki:12433259,darkmagenta:9109643,darkolivegreen:5597999,darkorange:16747520,darkorchid:10040012,darkred:9109504,darksalmon:15308410,darkseagreen:9419919,darkslateblue:4734347,darkslategray:3100495,darkslategrey:3100495,darkturquoise:52945,darkviolet:9699539,deeppink:16716947,deepskyblue:49151,dimgray:6908265,dimgrey:6908265,dodgerblue:2003199,firebrick:11674146,floralwhite:16775920,forestgreen:2263842,fuchsia:16711935,gainsboro:14474460,ghostwhite:16316671,gold:16766720,goldenrod:14329120,gray:8421504,green:32768,greenyellow:11403055,grey:8421504,honeydew:15794160,hotpink:16738740,indianred:13458524,indigo:4915330,ivory:16777200,khaki:15787660,lavender:15132410,lavenderblush:16773365,lawngreen:8190976,lemonchiffon:16775885,lightblue:11393254,lightcoral:15761536,lightcyan:14745599,lightgoldenrodyellow:16448210,lightgray:13882323,lightgreen:9498256,lightgrey:13882323,lightpink:16758465,lightsalmon:16752762,lightseagreen:2142890,lightskyblue:8900346,lightslategray:7833753,lightslategrey:7833753,lightsteelblue:11584734,lightyellow:16777184,lime:65280,limegreen:3329330,linen:16445670,magenta:16711935,maroon:8388608,mediumaquamarine:6737322,mediumblue:205,mediumorchid:12211667,mediumpurple:9662683,mediumseagreen:3978097,mediumslateblue:8087790,mediumspringgreen:64154,mediumturquoise:4772300,mediumvioletred:13047173,midnightblue:1644912,mintcream:16121850,mistyrose:16770273,moccasin:16770229,navajowhite:16768685,navy:128,oldlace:16643558,olive:8421376,olivedrab:7048739,orange:16753920,orangered:16729344,orchid:14315734,palegoldenrod:15657130,palegreen:10025880,paleturquoise:11529966,palevioletred:14381203,papayawhip:16773077,peachpuff:16767673,peru:13468991,pink:16761035,plum:14524637,powderblue:11591910,purple:8388736,rebeccapurple:6697881,red:16711680,rosybrown:12357519,royalblue:4286945,saddlebrown:9127187,salmon:16416882,sandybrown:16032864,seagreen:3050327,seashell:16774638,sienna:10506797,silver:12632256,skyblue:8900331,slateblue:6970061,slategray:7372944,slategrey:7372944,snow:16775930,springgreen:65407,steelblue:4620980,tan:13808780,teal:32896,thistle:14204888,tomato:16737095,turquoise:4251856,violet:15631086,wheat:16113331,white:16777215,whitesmoke:16119285,yellow:16776960,yellowgreen:10145074},es={h:0,s:0,l:0},La={h:0,s:0,l:0};Ft=class{constructor(t,e,n){return this.isColor=!0,this.r=1,this.g=1,this.b=1,this.set(t,e,n)}set(t,e,n){if(e===void 0&&n===void 0){let s=t;s&&s.isColor?this.copy(s):typeof s=="number"?this.setHex(s):typeof s=="string"&&this.setStyle(s)}else this.setRGB(t,e,n);return this}setScalar(t){return this.r=t,this.g=t,this.b=t,this}setHex(t,e=Pe){return t=Math.floor(t),this.r=(t>>16&255)/255,this.g=(t>>8&255)/255,this.b=(t&255)/255,Yt.colorSpaceToWorking(this,e),this}setRGB(t,e,n,s=Yt.workingColorSpace){return this.r=t,this.g=e,this.b=n,Yt.colorSpaceToWorking(this,s),this}setHSL(t,e,n,s=Yt.workingColorSpace){if(t=pu(t,1),e=Jt(e,0,1),n=Jt(n,0,1),e===0)this.r=this.g=this.b=n;else{let r=n<=.5?n*(1+e):n+e-n*e,o=2*n-r;this.r=uh(o,r,t+1/3),this.g=uh(o,r,t),this.b=uh(o,r,t-1/3)}return Yt.colorSpaceToWorking(this,s),this}setStyle(t,e=Pe){function n(r){r!==void 0&&parseFloat(r)<1&&Pt("Color: Alpha component of "+t+" will be ignored.")}let s;if(s=/^(\w+)\(([^\)]*)\)/.exec(t)){let r,o=s[1],a=s[2];switch(o){case"rgb":case"rgba":if(r=/^\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)\s*(?:,\s*(\d+(?:\.\d+)?|\.\d+)\s*)?$/.exec(a))return n(r[4]),this.setRGB(Math.min(255,parseInt(r[1],10))/255,Math.min(255,parseInt(r[2],10))/255,Math.min(255,parseInt(r[3],10))/255,e);if(r=/^\s*(\d+(?:\.\d+)?|\.\d+)\%\s*,\s*(\d+(?:\.\d+)?|\.\d+)\%\s*,\s*(\d+(?:\.\d+)?|\.\d+)\%\s*(?:,\s*(\d+(?:\.\d+)?|\.\d+)\s*)?$/.exec(a))return n(r[4]),this.setRGB(Math.min(100,parseFloat(r[1]))/100,Math.min(100,parseFloat(r[2]))/100,Math.min(100,parseFloat(r[3]))/100,e);break;case"hsl":case"hsla":if(r=/^\s*([+-]?(?:\d+(?:\.\d+)?|\.\d+))\s*,\s*(\d+(?:\.\d+)?|\.\d+)\%\s*,\s*(\d+(?:\.\d+)?|\.\d+)\%\s*(?:,\s*(\d+(?:\.\d+)?|\.\d+)\s*)?$/.exec(a))return n(r[4]),this.setHSL(parseFloat(r[1])/360,parseFloat(r[2])/100,parseFloat(r[3])/100,e);break;default:Pt("Color: Unknown color model "+t)}}else if(s=/^\#([A-Fa-f\d]+)$/.exec(t)){let r=s[1],o=r.length;if(o===3)return this.setRGB(parseInt(r.charAt(0),16)/15,parseInt(r.charAt(1),16)/15,parseInt(r.charAt(2),16)/15,e);if(o===6)return this.setHex(parseInt(r,16),e);Pt("Color: Invalid hex color "+t)}else if(t&&t.length>0)return this.setColorName(t,e);return this}setColorName(t,e=Pe){let n=Fp[t.toLowerCase()];return n!==void 0?this.setHex(n,e):Pt("Color: Unknown color "+t),this}clone(){return new this.constructor(this.r,this.g,this.b)}copy(t){return this.r=t.r,this.g=t.g,this.b=t.b,this}copySRGBToLinear(t){return this.r=Li(t.r),this.g=Li(t.g),this.b=Li(t.b),this}copyLinearToSRGB(t){return this.r=pr(t.r),this.g=pr(t.g),this.b=pr(t.b),this}convertSRGBToLinear(){return this.copySRGBToLinear(this),this}convertLinearToSRGB(){return this.copyLinearToSRGB(this),this}getHex(t=Pe){return Yt.workingToColorSpace(on.copy(this),t),Math.round(Jt(on.r*255,0,255))*65536+Math.round(Jt(on.g*255,0,255))*256+Math.round(Jt(on.b*255,0,255))}getHexString(t=Pe){return("000000"+this.getHex(t).toString(16)).slice(-6)}getHSL(t,e=Yt.workingColorSpace){Yt.workingToColorSpace(on.copy(this),e);let n=on.r,s=on.g,r=on.b,o=Math.max(n,s,r),a=Math.min(n,s,r),c,l,h=(a+o)/2;if(a===o)c=0,l=0;else{let d=o-a;switch(l=h<=.5?d/(o+a):d/(2-o-a),o){case n:c=(s-r)/d+(s<r?6:0);break;case s:c=(r-n)/d+2;break;case r:c=(n-s)/d+4;break}c/=6}return t.h=c,t.s=l,t.l=h,t}getRGB(t,e=Yt.workingColorSpace){return Yt.workingToColorSpace(on.copy(this),e),t.r=on.r,t.g=on.g,t.b=on.b,t}getStyle(t=Pe){Yt.workingToColorSpace(on.copy(this),t);let e=on.r,n=on.g,s=on.b;return t!==Pe?`color(${t} ${e.toFixed(3)} ${n.toFixed(3)} ${s.toFixed(3)})`:`rgb(${Math.round(e*255)},${Math.round(n*255)},${Math.round(s*255)})`}offsetHSL(t,e,n){return this.getHSL(es),this.setHSL(es.h+t,es.s+e,es.l+n)}add(t){return this.r+=t.r,this.g+=t.g,this.b+=t.b,this}addColors(t,e){return this.r=t.r+e.r,this.g=t.g+e.g,this.b=t.b+e.b,this}addScalar(t){return this.r+=t,this.g+=t,this.b+=t,this}sub(t){return this.r=Math.max(0,this.r-t.r),this.g=Math.max(0,this.g-t.g),this.b=Math.max(0,this.b-t.b),this}multiply(t){return this.r*=t.r,this.g*=t.g,this.b*=t.b,this}multiplyScalar(t){return this.r*=t,this.g*=t,this.b*=t,this}lerp(t,e){return this.r+=(t.r-this.r)*e,this.g+=(t.g-this.g)*e,this.b+=(t.b-this.b)*e,this}lerpColors(t,e,n){return this.r=t.r+(e.r-t.r)*n,this.g=t.g+(e.g-t.g)*n,this.b=t.b+(e.b-t.b)*n,this}lerpHSL(t,e){this.getHSL(es),t.getHSL(La);let n=fo(es.h,La.h,e),s=fo(es.s,La.s,e),r=fo(es.l,La.l,e);return this.setHSL(n,s,r),this}setFromVector3(t){return this.r=t.x,this.g=t.y,this.b=t.z,this}applyMatrix3(t){let e=this.r,n=this.g,s=this.b,r=t.elements;return this.r=r[0]*e+r[3]*n+r[6]*s,this.g=r[1]*e+r[4]*n+r[7]*s,this.b=r[2]*e+r[5]*n+r[8]*s,this}equals(t){return t.r===this.r&&t.g===this.g&&t.b===this.b}fromArray(t,e=0){return this.r=t[e],this.g=t[e+1],this.b=t[e+2],this}toArray(t=[],e=0){return t[e]=this.r,t[e+1]=this.g,t[e+2]=this.b,t}fromBufferAttribute(t,e){return this.r=t.getX(e),this.g=t.getY(e),this.b=t.getZ(e),this}toJSON(){return this.getHex()}*[Symbol.iterator](){yield this.r,yield this.g,yield this.b}},on=new Ft;Ft.NAMES=Fp;_o=class extends Te{constructor(){super(),this.isScene=!0,this.type="Scene",this.background=null,this.environment=null,this.fog=null,this.backgroundBlurriness=0,this.backgroundIntensity=1,this.backgroundRotation=new Ni,this.environmentIntensity=1,this.environmentRotation=new Ni,this.overrideMaterial=null,typeof __THREE_DEVTOOLS__<"u"&&__THREE_DEVTOOLS__.dispatchEvent(new CustomEvent("observe",{detail:this}))}copy(t,e){return super.copy(t,e),this.background=t.background!==null?t.background.clone():null,this.environment=t.environment!==null?t.environment.clone():null,this.fog=t.fog!==null?t.fog.clone():null,this.backgroundBlurriness=t.backgroundBlurriness,this.backgroundIntensity=t.backgroundIntensity,this.backgroundRotation.copy(t.backgroundRotation),this.environmentIntensity=t.environmentIntensity,this.environmentRotation.copy(t.environmentRotation),this.overrideMaterial=t.overrideMaterial!==null?t.overrideMaterial.clone():null,this.matrixAutoUpdate=t.matrixAutoUpdate,this}toJSON(t){let e=super.toJSON(t);return this.fog!==null&&(e.object.fog=this.fog.toJSON()),e.object.backgroundBlurriness=this.backgroundBlurriness,e.object.backgroundIntensity=this.backgroundIntensity,e.object.backgroundRotation=this.backgroundRotation.toArray(),e.object.environmentIntensity=this.environmentIntensity,e.object.environmentRotation=this.environmentRotation.toArray(),e}},si=new H,Ai=new H,dh=new H,Ri=new H,sr=new H,rr=new H,Tf=new H,fh=new H,ph=new H,mh=new H,gh=new le,xh=new le,_h=new le,os=class i{constructor(t=new H,e=new H,n=new H){this.a=t,this.b=e,this.c=n}static getNormal(t,e,n,s){s.subVectors(n,e),si.subVectors(t,e),s.cross(si);let r=s.lengthSq();return r>0?s.multiplyScalar(1/Math.sqrt(r)):s.set(0,0,0)}static getBarycoord(t,e,n,s,r){si.subVectors(s,e),Ai.subVectors(n,e),dh.subVectors(t,e);let o=si.dot(si),a=si.dot(Ai),c=si.dot(dh),l=Ai.dot(Ai),h=Ai.dot(dh),d=o*l-a*a;if(d===0)return r.set(0,0,0),null;let u=1/d,f=(l*c-a*h)*u,m=(o*h-a*c)*u;return r.set(1-f-m,m,f)}static containsPoint(t,e,n,s){return this.getBarycoord(t,e,n,s,Ri)===null?!1:Ri.x>=0&&Ri.y>=0&&Ri.x+Ri.y<=1}static getInterpolation(t,e,n,s,r,o,a,c){return this.getBarycoord(t,e,n,s,Ri)===null?(c.x=0,c.y=0,"z"in c&&(c.z=0),"w"in c&&(c.w=0),null):(c.setScalar(0),c.addScaledVector(r,Ri.x),c.addScaledVector(o,Ri.y),c.addScaledVector(a,Ri.z),c)}static getInterpolatedAttribute(t,e,n,s,r,o){return gh.setScalar(0),xh.setScalar(0),_h.setScalar(0),gh.fromBufferAttribute(t,e),xh.fromBufferAttribute(t,n),_h.fromBufferAttribute(t,s),o.setScalar(0),o.addScaledVector(gh,r.x),o.addScaledVector(xh,r.y),o.addScaledVector(_h,r.z),o}static isFrontFacing(t,e,n,s){return si.subVectors(n,e),Ai.subVectors(t,e),si.cross(Ai).dot(s)<0}set(t,e,n){return this.a.copy(t),this.b.copy(e),this.c.copy(n),this}setFromPointsAndIndices(t,e,n,s){return this.a.copy(t[e]),this.b.copy(t[n]),this.c.copy(t[s]),this}setFromAttributeAndIndices(t,e,n,s){return this.a.fromBufferAttribute(t,e),this.b.fromBufferAttribute(t,n),this.c.fromBufferAttribute(t,s),this}clone(){return new this.constructor().copy(this)}copy(t){return this.a.copy(t.a),this.b.copy(t.b),this.c.copy(t.c),this}getArea(){return si.subVectors(this.c,this.b),Ai.subVectors(this.a,this.b),si.cross(Ai).length()*.5}getMidpoint(t){return t.addVectors(this.a,this.b).add(this.c).multiplyScalar(1/3)}getNormal(t){return i.getNormal(this.a,this.b,this.c,t)}getPlane(t){return t.setFromCoplanarPoints(this.a,this.b,this.c)}getBarycoord(t,e){return i.getBarycoord(t,this.a,this.b,this.c,e)}getInterpolation(t,e,n,s,r){return i.getInterpolation(t,this.a,this.b,this.c,e,n,s,r)}containsPoint(t){return i.containsPoint(t,this.a,this.b,this.c)}isFrontFacing(t){return i.isFrontFacing(this.a,this.b,this.c,t)}intersectsBox(t){return t.intersectsTriangle(this)}closestPointToPoint(t,e){let n=this.a,s=this.b,r=this.c,o,a;sr.subVectors(s,n),rr.subVectors(r,n),fh.subVectors(t,n);let c=sr.dot(fh),l=rr.dot(fh);if(c<=0&&l<=0)return e.copy(n);ph.subVectors(t,s);let h=sr.dot(ph),d=rr.dot(ph);if(h>=0&&d<=h)return e.copy(s);let u=c*d-h*l;if(u<=0&&c>=0&&h<=0&&c-h>0)return o=c/(c-h),e.copy(n).addScaledVector(sr,o);mh.subVectors(t,r);let f=sr.dot(mh),m=rr.dot(mh);if(m>=0&&f<=m)return e.copy(r);let y=f*l-c*m;if(y<=0&&l>=0&&m<=0)return a=l/(l-m),e.copy(n).addScaledVector(rr,a);let p=h*m-f*d;if(p<=0&&d-h>=0&&f-m>=0)return Tf.subVectors(r,s),a=(d-h)/(d-h+(f-m)),e.copy(s).addScaledVector(Tf,a);let g=1/(p+y+u);return o=y*g,a=u*g,e.copy(n).addScaledVector(sr,o).addScaledVector(rr,a)}equals(t){return t.a.equals(this.a)&&t.b.equals(this.b)&&t.c.equals(this.c)}},xn=class{constructor(t=new H(1/0,1/0,1/0),e=new H(-1/0,-1/0,-1/0)){this.isBox3=!0,this.min=t,this.max=e}set(t,e){return this.min.copy(t),this.max.copy(e),this}setFromArray(t){this.makeEmpty();for(let e=0,n=t.length;e<n;e+=3)this.expandByPoint(ri.fromArray(t,e));return this}setFromBufferAttribute(t){this.makeEmpty();for(let e=0,n=t.count;e<n;e++)this.expandByPoint(ri.fromBufferAttribute(t,e));return this}setFromPoints(t){this.makeEmpty();for(let e=0,n=t.length;e<n;e++)this.expandByPoint(t[e]);return this}setFromCenterAndSize(t,e){let n=ri.copy(e).multiplyScalar(.5);return this.min.copy(t).sub(n),this.max.copy(t).add(n),this}setFromObject(t,e=!1){return this.makeEmpty(),this.expandByObject(t,e)}clone(){return new this.constructor().copy(this)}copy(t){return this.min.copy(t.min),this.max.copy(t.max),this}makeEmpty(){return this.min.x=this.min.y=this.min.z=1/0,this.max.x=this.max.y=this.max.z=-1/0,this}isEmpty(){return this.max.x<this.min.x||this.max.y<this.min.y||this.max.z<this.min.z}getCenter(t){return this.isEmpty()?t.set(0,0,0):t.addVectors(this.min,this.max).multiplyScalar(.5)}getSize(t){return this.isEmpty()?t.set(0,0,0):t.subVectors(this.max,this.min)}expandByPoint(t){return this.min.min(t),this.max.max(t),this}expandByVector(t){return this.min.sub(t),this.max.add(t),this}expandByScalar(t){return this.min.addScalar(-t),this.max.addScalar(t),this}expandByObject(t,e=!1){t.updateWorldMatrix(!1,!1);let n=t.geometry;if(n!==void 0){let r=n.getAttribute("position");if(e===!0&&r!==void 0&&t.isInstancedMesh!==!0&&t.isBatchedMesh!==!0)for(let o=0,a=r.count;o<a;o++)t.isMesh===!0?t.getVertexPosition(o,ri):ri.fromBufferAttribute(r,o),ri.applyMatrix4(t.matrixWorld),this.expandByPoint(ri);else t.boundingBox!==void 0?(t.boundingBox===null&&t.computeBoundingBox(),Da.copy(t.boundingBox)):(n.boundingBox===null&&n.computeBoundingBox(),Da.copy(n.boundingBox)),Da.applyMatrix4(t.matrixWorld),this.union(Da)}let s=t.children;for(let r=0,o=s.length;r<o;r++)this.expandByObject(s[r],e);return this}containsPoint(t){return t.x>=this.min.x&&t.x<=this.max.x&&t.y>=this.min.y&&t.y<=this.max.y&&t.z>=this.min.z&&t.z<=this.max.z}containsBox(t){return this.min.x<=t.min.x&&t.max.x<=this.max.x&&this.min.y<=t.min.y&&t.max.y<=this.max.y&&this.min.z<=t.min.z&&t.max.z<=this.max.z}getParameter(t,e){return e.set((t.x-this.min.x)/(this.max.x-this.min.x),(t.y-this.min.y)/(this.max.y-this.min.y),(t.z-this.min.z)/(this.max.z-this.min.z))}intersectsBox(t){return t.max.x>=this.min.x&&t.min.x<=this.max.x&&t.max.y>=this.min.y&&t.min.y<=this.max.y&&t.max.z>=this.min.z&&t.min.z<=this.max.z}intersectsSphere(t){return this.clampPoint(t.center,ri),ri.distanceToSquared(t.center)<=t.radius*t.radius}intersectsPlane(t){let e,n;return t.normal.x>0?(e=t.normal.x*this.min.x,n=t.normal.x*this.max.x):(e=t.normal.x*this.max.x,n=t.normal.x*this.min.x),t.normal.y>0?(e+=t.normal.y*this.min.y,n+=t.normal.y*this.max.y):(e+=t.normal.y*this.max.y,n+=t.normal.y*this.min.y),t.normal.z>0?(e+=t.normal.z*this.min.z,n+=t.normal.z*this.max.z):(e+=t.normal.z*this.max.z,n+=t.normal.z*this.min.z),e<=-t.constant&&n>=-t.constant}intersectsTriangle(t){if(this.isEmpty())return!1;this.getCenter(io),Na.subVectors(this.max,io),or.subVectors(t.a,io),ar.subVectors(t.b,io),cr.subVectors(t.c,io),ns.subVectors(ar,or),is.subVectors(cr,ar),bs.subVectors(or,cr);let e=[0,-ns.z,ns.y,0,-is.z,is.y,0,-bs.z,bs.y,ns.z,0,-ns.x,is.z,0,-is.x,bs.z,0,-bs.x,-ns.y,ns.x,0,-is.y,is.x,0,-bs.y,bs.x,0];return!yh(e,or,ar,cr,Na)||(e=[1,0,0,0,1,0,0,0,1],!yh(e,or,ar,cr,Na))?!1:(Fa.crossVectors(ns,is),e=[Fa.x,Fa.y,Fa.z],yh(e,or,ar,cr,Na))}clampPoint(t,e){return e.copy(t).clamp(this.min,this.max)}distanceToPoint(t){return this.clampPoint(t,ri).distanceTo(t)}getBoundingSphere(t){return this.isEmpty()?t.makeEmpty():(this.getCenter(t.center),t.radius=this.getSize(ri).length()*.5),t}intersect(t){return this.min.max(t.min),this.max.min(t.max),this.isEmpty()&&this.makeEmpty(),this}union(t){return this.min.min(t.min),this.max.max(t.max),this}applyMatrix4(t){return this.isEmpty()?this:(Ci[0].set(this.min.x,this.min.y,this.min.z).applyMatrix4(t),Ci[1].set(this.min.x,this.min.y,this.max.z).applyMatrix4(t),Ci[2].set(this.min.x,this.max.y,this.min.z).applyMatrix4(t),Ci[3].set(this.min.x,this.max.y,this.max.z).applyMatrix4(t),Ci[4].set(this.max.x,this.min.y,this.min.z).applyMatrix4(t),Ci[5].set(this.max.x,this.min.y,this.max.z).applyMatrix4(t),Ci[6].set(this.max.x,this.max.y,this.min.z).applyMatrix4(t),Ci[7].set(this.max.x,this.max.y,this.max.z).applyMatrix4(t),this.setFromPoints(Ci),this)}translate(t){return this.min.add(t),this.max.add(t),this}equals(t){return t.min.equals(this.min)&&t.max.equals(this.max)}toJSON(){return{min:this.min.toArray(),max:this.max.toArray()}}fromJSON(t){return this.min.fromArray(t.min),this.max.fromArray(t.max),this}},Ci=[new H,new H,new H,new H,new H,new H,new H,new H],ri=new H,Da=new xn,or=new H,ar=new H,cr=new H,ns=new H,is=new H,bs=new H,io=new H,Na=new H,Fa=new H,Ss=new H;Fe=new H,Ua=new Kt,Ig=0,Qe=class extends fi{constructor(t,e,n=!1){if(super(),Array.isArray(t))throw new TypeError("THREE.BufferAttribute: array should be a Typed Array.");this.isBufferAttribute=!0,Object.defineProperty(this,"id",{value:Ig++}),this.name="",this.array=t,this.itemSize=e,this.count=t!==void 0?t.length/e:0,this.normalized=n,this.usage=du,this.updateRanges=[],this.gpuType=Bn,this.version=0,this._normalizationScale=t!==void 0?pl(t):void 0}onUploadCallback(){}set needsUpdate(t){t===!0&&this.version++}setUsage(t){return this.usage=t,this}addUpdateRange(t,e){this.updateRanges.push({start:t,count:e})}clearUpdateRanges(){this.updateRanges.length=0}copy(t){return this.name=t.name,this.array=new t.array.constructor(t.array),this.itemSize=t.itemSize,this.count=t.count,this.normalized=t.normalized,this.usage=t.usage,this.gpuType=t.gpuType,this._normalizationScale=t._normalizationScale,this}copyAt(t,e,n){t*=this.itemSize,n*=e.itemSize;for(let s=0,r=this.itemSize;s<r;s++)this.array[t+s]=e.array[n+s];return this}copyArray(t){return this.array.set(t),this}applyMatrix3(t){if(this.itemSize===2)for(let e=0,n=this.count;e<n;e++)Ua.fromBufferAttribute(this,e),Ua.applyMatrix3(t),this.setXY(e,Ua.x,Ua.y);else if(this.itemSize===3)for(let e=0,n=this.count;e<n;e++)Fe.fromBufferAttribute(this,e),Fe.applyMatrix3(t),this.setXYZ(e,Fe.x,Fe.y,Fe.z);return this}applyMatrix4(t){for(let e=0,n=this.count;e<n;e++)Fe.fromBufferAttribute(this,e),Fe.applyMatrix4(t),this.setXYZ(e,Fe.x,Fe.y,Fe.z);return this}applyNormalMatrix(t){for(let e=0,n=this.count;e<n;e++)Fe.fromBufferAttribute(this,e),Fe.applyNormalMatrix(t),this.setXYZ(e,Fe.x,Fe.y,Fe.z);return this}transformDirection(t){for(let e=0,n=this.count;e<n;e++)Fe.fromBufferAttribute(this,e),Fe.transformDirection(t),this.setXYZ(e,Fe.x,Fe.y,Fe.z);return this}set(t,e=0){return this.array.set(t,e),this}getComponent(t,e){let n=this.array[t*this.itemSize+e];return this.normalized&&(n=this._denormalize(n)),n}setComponent(t,e,n){return this.normalized&&(n=this._normalize(n)),this.array[t*this.itemSize+e]=n,this}getX(t){let e=this.array[t*this.itemSize];return this.normalized&&(e=this._denormalize(e)),e}setX(t,e){return this.normalized&&(e=this._normalize(e)),this.array[t*this.itemSize]=e,this}getY(t){let e=this.array[t*this.itemSize+1];return this.normalized&&(e=this._denormalize(e)),e}setY(t,e){return this.normalized&&(e=this._normalize(e)),this.array[t*this.itemSize+1]=e,this}getZ(t){let e=this.array[t*this.itemSize+2];return this.normalized&&(e=this._denormalize(e)),e}setZ(t,e){return this.normalized&&(e=this._normalize(e)),this.array[t*this.itemSize+2]=e,this}getW(t){let e=this.array[t*this.itemSize+3];return this.normalized&&(e=this._denormalize(e)),e}setW(t,e){return this.normalized&&(e=this._normalize(e)),this.array[t*this.itemSize+3]=e,this}setXY(t,e,n){return t*=this.itemSize,this.normalized&&(e=this._normalize(e),n=this._normalize(n)),this.array[t+0]=e,this.array[t+1]=n,this}setXYZ(t,e,n,s){return t*=this.itemSize,this.normalized&&(e=this._normalize(e),n=this._normalize(n),s=this._normalize(s)),this.array[t+0]=e,this.array[t+1]=n,this.array[t+2]=s,this}setXYZW(t,e,n,s,r){return t*=this.itemSize,this.normalized&&(e=this._normalize(e),n=this._normalize(n),s=this._normalize(s),r=this._normalize(r)),this.array[t+0]=e,this.array[t+1]=n,this.array[t+2]=s,this.array[t+3]=r,this}onUpload(t){return this.onUploadCallback=t,this}clone(){return new this.constructor(this.array,this.itemSize).copy(this)}toJSON(){let t={itemSize:this.itemSize,type:this.array.constructor.name,array:Array.from(this.array),normalized:this.normalized};return t.name=this.name,t.usage=this.usage,t.gpuType=this.gpuType,t}dispose(){this.dispatchEvent({type:"dispose"})}_denormalize(t){let e=this._normalizationScale;return e!==void 0?Math.max(t/e,-1):gu(t,this.array)}_normalize(t){let e=this._normalizationScale;return e!==void 0?Math.round(t*e):xu(t,this.array)}},yo=class extends Qe{constructor(t,e,n){super(new Uint16Array(t),e,n)}},vo=class extends Qe{constructor(t,e,n){super(new Uint32Array(t),e,n)}},mn=class extends Qe{constructor(t,e,n){super(new Float32Array(t),e,n)}},Lg=new xn,so=new H,vh=new H,En=class{constructor(t=new H,e=-1){this.isSphere=!0,this.center=t,this.radius=e}set(t,e){return this.center.copy(t),this.radius=e,this}setFromPoints(t,e){let n=this.center;e!==void 0?n.copy(e):Lg.setFromPoints(t).getCenter(n);let s=0;for(let r=0,o=t.length;r<o;r++)s=Math.max(s,n.distanceToSquared(t[r]));return this.radius=Math.sqrt(s),this}copy(t){return this.center.copy(t.center),this.radius=t.radius,this}isEmpty(){return this.radius<0}makeEmpty(){return this.center.set(0,0,0),this.radius=-1,this}containsPoint(t){return t.distanceToSquared(this.center)<=this.radius*this.radius}distanceToPoint(t){return t.distanceTo(this.center)-this.radius}intersectsSphere(t){let e=this.radius+t.radius;return t.center.distanceToSquared(this.center)<=e*e}intersectsBox(t){return t.intersectsSphere(this)}intersectsPlane(t){return Math.abs(t.distanceToPoint(this.center))<=this.radius}clampPoint(t,e){let n=this.center.distanceToSquared(t);return e.copy(t),n>this.radius*this.radius&&(e.sub(this.center).normalize(),e.multiplyScalar(this.radius).add(this.center)),e}getBoundingBox(t){return this.isEmpty()?(t.makeEmpty(),t):(t.set(this.center,this.center),t.expandByScalar(this.radius),t)}applyMatrix4(t){return this.center.applyMatrix4(t),this.radius=this.radius*t.getMaxScaleOnAxis(),this}translate(t){return this.center.add(t),this}expandByPoint(t){if(this.isEmpty())return this.center.copy(t),this.radius=0,this;so.subVectors(t,this.center);let e=so.lengthSq();if(e>this.radius*this.radius){let n=Math.sqrt(e),s=(n-this.radius)*.5;this.center.addScaledVector(so,s/n),this.radius+=s}return this}union(t){return t.isEmpty()?this:this.isEmpty()?(this.copy(t),this):(this.center.equals(t.center)===!0?this.radius=Math.max(this.radius,t.radius):(vh.subVectors(t.center,this.center).setLength(t.radius),this.expandByPoint(so.copy(t.center).add(vh)),this.expandByPoint(so.copy(t.center).sub(vh))),this)}equals(t){return t.center.equals(this.center)&&t.radius===this.radius}clone(){return new this.constructor().copy(this)}toJSON(){return{radius:this.radius,center:this.center.toArray()}}fromJSON(t){return this.radius=t.radius,this.center.fromArray(t.center),this}},Dg=0,Xn=new Bt,Mh=new Te,lr=new H,Fn=new xn,ro=new xn,Ke=new H,An=class i extends fi{constructor(){super(),this.isBufferGeometry=!0,Object.defineProperty(this,"id",{value:Dg++}),this.uuid=yi(),this.name="",this.type="BufferGeometry",this.index=null,this.indirect=null,this.indirectOffset=0,this.attributes={},this.morphAttributes={},this.morphTargetsRelative=!1,this.groups=[],this.boundingBox=null,this.boundingSphere=null,this.drawRange={start:0,count:1/0},this.userData={},this._transformed=!1}getIndex(){return this.index}setIndex(t){return Array.isArray(t)?this.index=new(sg(t)?vo:yo)(t,1):this.index=t,this}setIndirect(t,e=0){return this.indirect=t,this.indirectOffset=e,this}getIndirect(){return this.indirect}getAttribute(t){return this.attributes[t]}setAttribute(t,e){return this.attributes[t]=e,this}deleteAttribute(t){return delete this.attributes[t],this}hasAttribute(t){return this.attributes[t]!==void 0}addGroup(t,e,n=0){this.groups.push({start:t,count:e,materialIndex:n})}clearGroups(){this.groups=[]}setDrawRange(t,e){this.drawRange.start=t,this.drawRange.count=e}applyMatrix4(t){let e=this.attributes.position;e!==void 0&&(e.applyMatrix4(t),e.needsUpdate=!0);let n=this.attributes.normal;if(n!==void 0){let r=new kt().getNormalMatrix(t);n.applyNormalMatrix(r),n.needsUpdate=!0}let s=this.attributes.tangent;return s!==void 0&&(s.transformDirection(t),s.needsUpdate=!0),this.boundingBox!==null&&this.computeBoundingBox(),this.boundingSphere!==null&&this.computeBoundingSphere(),this._transformed=!0,this}applyQuaternion(t){return Xn.makeRotationFromQuaternion(t),this.applyMatrix4(Xn),this}rotateX(t){return Xn.makeRotationX(t),this.applyMatrix4(Xn),this}rotateY(t){return Xn.makeRotationY(t),this.applyMatrix4(Xn),this}rotateZ(t){return Xn.makeRotationZ(t),this.applyMatrix4(Xn),this}translate(t,e,n){return Xn.makeTranslation(t,e,n),this.applyMatrix4(Xn),this}scale(t,e,n){return Xn.makeScale(t,e,n),this.applyMatrix4(Xn),this}lookAt(t){return Mh.lookAt(t),Mh.updateMatrix(),this.applyMatrix4(Mh.matrix),this}center(){return this.computeBoundingBox(),this.boundingBox.getCenter(lr).negate(),this.translate(lr.x,lr.y,lr.z),this}setFromPoints(t){let e=this.getAttribute("position");if(e===void 0){let n=[];for(let s=0,r=t.length;s<r;s++){let o=t[s];n.push(o.x,o.y,o.z||0)}this.setAttribute("position",new mn(n,3))}else{let n=Math.min(t.length,e.count);for(let s=0;s<n;s++){let r=t[s];e.setXYZ(s,r.x,r.y,r.z||0)}t.length>e.count&&Pt("BufferGeometry: Buffer size too small for points data. Use .dispose() and create a new geometry."),e.needsUpdate=!0}return this}computeBoundingBox(){this.boundingBox===null&&(this.boundingBox=new xn);let t=this.attributes.position,e=this.morphAttributes.position;if(t&&t.isGLBufferAttribute){Ot("BufferGeometry.computeBoundingBox(): GLBufferAttribute requires a manual bounding box.",this),this.boundingBox.set(new H(-1/0,-1/0,-1/0),new H(1/0,1/0,1/0));return}if(t!==void 0){if(this.boundingBox.setFromBufferAttribute(t),e)for(let n=0,s=e.length;n<s;n++){let r=e[n];Fn.setFromBufferAttribute(r),this.morphTargetsRelative?(Ke.addVectors(this.boundingBox.min,Fn.min),this.boundingBox.expandByPoint(Ke),Ke.addVectors(this.boundingBox.max,Fn.max),this.boundingBox.expandByPoint(Ke)):(this.boundingBox.expandByPoint(Fn.min),this.boundingBox.expandByPoint(Fn.max))}}else this.boundingBox.makeEmpty();(isNaN(this.boundingBox.min.x)||isNaN(this.boundingBox.min.y)||isNaN(this.boundingBox.min.z))&&Ot('BufferGeometry.computeBoundingBox(): Computed min/max have NaN values. The "position" attribute is likely to have NaN values.',this)}computeBoundingSphere(){this.boundingSphere===null&&(this.boundingSphere=new En);let t=this.attributes.position,e=this.morphAttributes.position;if(t&&t.isGLBufferAttribute){Ot("BufferGeometry.computeBoundingSphere(): GLBufferAttribute requires a manual bounding sphere.",this),this.boundingSphere.set(new H,1/0);return}if(t){let n=this.boundingSphere.center;if(Fn.setFromBufferAttribute(t),e)for(let r=0,o=e.length;r<o;r++){let a=e[r];ro.setFromBufferAttribute(a),this.morphTargetsRelative?(Ke.addVectors(Fn.min,ro.min),Fn.expandByPoint(Ke),Ke.addVectors(Fn.max,ro.max),Fn.expandByPoint(Ke)):(Fn.expandByPoint(ro.min),Fn.expandByPoint(ro.max))}Fn.getCenter(n);let s=0;for(let r=0,o=t.count;r<o;r++)Ke.fromBufferAttribute(t,r),s=Math.max(s,n.distanceToSquared(Ke));if(e)for(let r=0,o=e.length;r<o;r++){let a=e[r],c=this.morphTargetsRelative;for(let l=0,h=a.count;l<h;l++)Ke.fromBufferAttribute(a,l),c&&(lr.fromBufferAttribute(t,l),Ke.add(lr)),s=Math.max(s,n.distanceToSquared(Ke))}this.boundingSphere.radius=Math.sqrt(s),isNaN(this.boundingSphere.radius)&&Ot('BufferGeometry.computeBoundingSphere(): Computed radius is NaN. The "position" attribute is likely to have NaN values.',this)}}computeTangents(){let t=this.index,e=this.attributes;if(t===null||e.position===void 0||e.normal===void 0||e.uv===void 0){Ot("BufferGeometry: .computeTangents() failed. Missing required attributes (index, position, normal or uv)");return}let n=e.position,s=e.normal,r=e.uv,o=this.getAttribute("tangent");(o===void 0||o.count!==n.count)&&(o=new Qe(new Float32Array(4*n.count),4),this.setAttribute("tangent",o));let a=[],c=[],l=new Uint8Array(n.count);for(let P=0;P<n.count;P++)a[P]=new H,c[P]=new H;let h=new H,d=new H,u=new H,f=new Kt,m=new Kt,y=new Kt,p=new H,g=new H;function x(P,C,L){l[P]=l[C]=l[L]=1,h.fromBufferAttribute(n,P),d.fromBufferAttribute(n,C),u.fromBufferAttribute(n,L),f.fromBufferAttribute(r,P),m.fromBufferAttribute(r,C),y.fromBufferAttribute(r,L),d.sub(h),u.sub(h),m.sub(f),y.sub(f);let D=1/(m.x*y.y-y.x*m.y);isFinite(D)&&(p.copy(d).multiplyScalar(y.y).addScaledVector(u,-m.y).multiplyScalar(D),g.copy(u).multiplyScalar(m.x).addScaledVector(d,-y.x).multiplyScalar(D),a[P].add(p),a[C].add(p),a[L].add(p),c[P].add(g),c[C].add(g),c[L].add(g))}let M=this.groups;M.length===0&&(M=[{start:0,count:t.count}]);for(let P=0,C=M.length;P<C;++P){let L=M[P],D=L.start,I=L.count;for(let A=D,U=D+I;A<U;A+=3)x(t.getX(A+0),t.getX(A+1),t.getX(A+2))}let v=new H,E=new H,w=new H,_=new H;function b(P){w.fromBufferAttribute(s,P),_.copy(w);let C=a[P];v.copy(C),v.sub(w.multiplyScalar(w.dot(C))).normalize(),E.crossVectors(_,C);let D=E.dot(c[P])<0?-1:1;o.setXYZW(P,v.x,v.y,v.z,D)}for(let P=0,C=n.count;P<C;++P)l[P]&&b(P);this._transformed=!0}computeVertexNormals(){let t=this.index,e=this.getAttribute("position");if(e!==void 0){let n=this.getAttribute("normal");if(n===void 0||n.count!==e.count)n=new Qe(new Float32Array(e.count*3),3),this.setAttribute("normal",n);else for(let u=0,f=n.count;u<f;u++)n.setXYZ(u,0,0,0);let s=new H,r=new H,o=new H,a=new H,c=new H,l=new H,h=new H,d=new H;if(t)for(let u=0,f=t.count;u<f;u+=3){let m=t.getX(u+0),y=t.getX(u+1),p=t.getX(u+2);s.fromBufferAttribute(e,m),r.fromBufferAttribute(e,y),o.fromBufferAttribute(e,p),h.subVectors(o,r),d.subVectors(s,r),h.cross(d),a.fromBufferAttribute(n,m),c.fromBufferAttribute(n,y),l.fromBufferAttribute(n,p),a.add(h),c.add(h),l.add(h),n.setXYZ(m,a.x,a.y,a.z),n.setXYZ(y,c.x,c.y,c.z),n.setXYZ(p,l.x,l.y,l.z)}else for(let u=0,f=e.count;u<f;u+=3)s.fromBufferAttribute(e,u+0),r.fromBufferAttribute(e,u+1),o.fromBufferAttribute(e,u+2),h.subVectors(o,r),d.subVectors(s,r),h.cross(d),n.setXYZ(u+0,h.x,h.y,h.z),n.setXYZ(u+1,h.x,h.y,h.z),n.setXYZ(u+2,h.x,h.y,h.z);this.normalizeNormals(),n.needsUpdate=!0}}normalizeNormals(){let t=this.attributes.normal;for(let e=0,n=t.count;e<n;e++)Ke.fromBufferAttribute(t,e),Ke.normalize(),t.setXYZ(e,Ke.x,Ke.y,Ke.z)}toNonIndexed(){function t(a,c){let l=a.array,h=a.itemSize,d=a.normalized,u=new l.constructor(c.length*h),f=0,m=0;for(let y=0,p=c.length;y<p;y++){a.isInterleavedBufferAttribute?f=c[y]*a.data.stride+a.offset:f=c[y]*h;for(let g=0;g<h;g++)u[m++]=l[f++]}return new Qe(u,h,d)}if(this.index===null)return Pt("BufferGeometry.toNonIndexed(): BufferGeometry is already non-indexed."),this;let e=new i,n=this.index.array,s=this.attributes;for(let a in s){let c=s[a],l=t(c,n);e.setAttribute(a,l)}let r=this.morphAttributes;for(let a in r){let c=[],l=r[a];for(let h=0,d=l.length;h<d;h++){let u=l[h],f=t(u,n);c.push(f)}e.morphAttributes[a]=c}e.morphTargetsRelative=this.morphTargetsRelative;let o=this.groups;for(let a=0,c=o.length;a<c;a++){let l=o[a];e.addGroup(l.start,l.count,l.materialIndex)}return e}toJSON(){let t={metadata:{version:4.7,type:"BufferGeometry",generator:"BufferGeometry.toJSON"}};if(t.uuid=this.uuid,t.type=this.parameters!==void 0&&this._transformed===!0?"BufferGeometry":this.type,t.name=this.name,Object.keys(this.userData).length>0&&(t.userData=this.userData),this.parameters!==void 0&&this._transformed!==!0){let c=this.parameters;for(let l in c)c[l]!==void 0&&(t[l]=c[l]);return t}t.data={attributes:{}};let e=this.index;e!==null&&(t.data.index={type:e.array.constructor.name,array:Array.prototype.slice.call(e.array)});let n=this.attributes;for(let c in n){let l=n[c];t.data.attributes[c]=l.toJSON(t.data)}let s={},r=!1;for(let c in this.morphAttributes){let l=this.morphAttributes[c],h=[];for(let d=0,u=l.length;d<u;d++){let f=l[d];h.push(f.toJSON(t.data))}h.length>0&&(s[c]=h,r=!0)}r&&(t.data.morphAttributes=s,t.data.morphTargetsRelative=this.morphTargetsRelative);let o=this.groups;o.length>0&&(t.data.groups=JSON.parse(JSON.stringify(o)));let a=this.boundingSphere;return a!==null&&(t.data.boundingSphere=a.toJSON()),t}clone(){return new this.constructor().copy(this)}copy(t){this.index=null,this.attributes={},this.morphAttributes={},this.groups=[],this.boundingBox=null,this.boundingSphere=null;let e={};this.name=t.name;let n=t.index;n!==null&&this.setIndex(n.clone());let s=t.attributes;for(let l in s){let h=s[l];this.setAttribute(l,h.clone(e))}let r=t.morphAttributes;for(let l in r){let h=[],d=r[l];for(let u=0,f=d.length;u<f;u++)h.push(d[u].clone(e));this.morphAttributes[l]=h}this.morphTargetsRelative=t.morphTargetsRelative;let o=t.groups;for(let l=0,h=o.length;l<h;l++){let d=o[l];this.addGroup(d.start,d.count,d.materialIndex)}let a=t.boundingBox;a!==null&&(this.boundingBox=a.clone());let c=t.boundingSphere;return c!==null&&(this.boundingSphere=c.clone()),this.drawRange.start=t.drawRange.start,this.drawRange.count=t.drawRange.count,this.userData=t.userData,this._transformed=t._transformed,this}dispose(){this.dispatchEvent({type:"dispose"})}},br=class{constructor(t,e){this.isInterleavedBuffer=!0,this.array=t,this.stride=e,this.count=t!==void 0?t.length/e:0,this.usage=du,this.updateRanges=[],this.version=0,this.uuid=yi()}onUploadCallback(){}set needsUpdate(t){t===!0&&this.version++}setUsage(t){return this.usage=t,this}addUpdateRange(t,e){this.updateRanges.push({start:t,count:e})}clearUpdateRanges(){this.updateRanges.length=0}copy(t){return this.array=new t.array.constructor(t.array),this.count=t.count,this.stride=t.stride,this.usage=t.usage,this}copyAt(t,e,n){t*=this.stride,n*=e.stride;for(let s=0,r=this.stride;s<r;s++)this.array[t+s]=e.array[n+s];return this}set(t,e=0){return this.array.set(t,e),this}clone(t){t.arrayBuffers===void 0&&(t.arrayBuffers={});let e=wf(this.array);t.arrayBuffers[e]===void 0&&(t.arrayBuffers[e]=this.array.slice(0).buffer);let n=new this.array.constructor(t.arrayBuffers[e]),s=new this.constructor(n,this.stride);return s.setUsage(this.usage),s}onUpload(t){return this.onUploadCallback=t,this}toJSON(t){t.arrayBuffers===void 0&&(t.arrayBuffers={});let e=wf(this.array);t.arrayBuffers[e]===void 0&&(t.arrayBuffers[e]=Array.from(new Uint32Array(this.array.slice(0).buffer)));let n={uuid:this.uuid,buffer:e,type:this.array.constructor.name,stride:this.stride};return n.usage=this.usage,n}};pn=new H,Sr=class i{constructor(t,e,n,s=!1){this.isInterleavedBufferAttribute=!0,this.name="",this.data=t,this.itemSize=e,this.offset=n,this.normalized=s,this._normalizationScale=t!==void 0?pl(t.array):void 0}get count(){return this.data.count}get array(){return this.data.array}set needsUpdate(t){this.data.needsUpdate=t}applyMatrix4(t){for(let e=0,n=this.data.count;e<n;e++)pn.fromBufferAttribute(this,e),pn.applyMatrix4(t),this.setXYZ(e,pn.x,pn.y,pn.z);return this}applyNormalMatrix(t){for(let e=0,n=this.count;e<n;e++)pn.fromBufferAttribute(this,e),pn.applyNormalMatrix(t),this.setXYZ(e,pn.x,pn.y,pn.z);return this}transformDirection(t){for(let e=0,n=this.count;e<n;e++)pn.fromBufferAttribute(this,e),pn.transformDirection(t),this.setXYZ(e,pn.x,pn.y,pn.z);return this}getComponent(t,e){let n=this.array[t*this.data.stride+this.offset+e];return this.normalized&&(n=this._denormalize(n)),n}setComponent(t,e,n){return this.normalized&&(n=this._normalize(n)),this.data.array[t*this.data.stride+this.offset+e]=n,this}setX(t,e){return this.normalized&&(e=this._normalize(e)),this.data.array[t*this.data.stride+this.offset]=e,this}setY(t,e){return this.normalized&&(e=this._normalize(e)),this.data.array[t*this.data.stride+this.offset+1]=e,this}setZ(t,e){return this.normalized&&(e=this._normalize(e)),this.data.array[t*this.data.stride+this.offset+2]=e,this}setW(t,e){return this.normalized&&(e=this._normalize(e)),this.data.array[t*this.data.stride+this.offset+3]=e,this}getX(t){let e=this.data.array[t*this.data.stride+this.offset];return this.normalized&&(e=this._denormalize(e)),e}getY(t){let e=this.data.array[t*this.data.stride+this.offset+1];return this.normalized&&(e=this._denormalize(e)),e}getZ(t){let e=this.data.array[t*this.data.stride+this.offset+2];return this.normalized&&(e=this._denormalize(e)),e}getW(t){let e=this.data.array[t*this.data.stride+this.offset+3];return this.normalized&&(e=this._denormalize(e)),e}setXY(t,e,n){return t=t*this.data.stride+this.offset,this.normalized&&(e=this._normalize(e),n=this._normalize(n)),this.data.array[t+0]=e,this.data.array[t+1]=n,this}setXYZ(t,e,n,s){return t=t*this.data.stride+this.offset,this.normalized&&(e=this._normalize(e),n=this._normalize(n),s=this._normalize(s)),this.data.array[t+0]=e,this.data.array[t+1]=n,this.data.array[t+2]=s,this}setXYZW(t,e,n,s,r){return t=t*this.data.stride+this.offset,this.normalized&&(e=this._normalize(e),n=this._normalize(n),s=this._normalize(s),r=this._normalize(r)),this.data.array[t+0]=e,this.data.array[t+1]=n,this.data.array[t+2]=s,this.data.array[t+3]=r,this}clone(t){if(t===void 0){mo("InterleavedBufferAttribute.clone(): Cloning an interleaved buffer attribute will de-interleave buffer data.");let e=[];for(let n=0;n<this.count;n++){let s=n*this.data.stride+this.offset;for(let r=0;r<this.itemSize;r++)e.push(this.data.array[s+r])}return new Qe(new this.array.constructor(e),this.itemSize,this.normalized)}else return t.interleavedBuffers===void 0&&(t.interleavedBuffers={}),t.interleavedBuffers[this.data.uuid]===void 0&&(t.interleavedBuffers[this.data.uuid]=this.data.clone(t)),new i(t.interleavedBuffers[this.data.uuid],this.itemSize,this.offset,this.normalized)}toJSON(t){if(t===void 0){mo("InterleavedBufferAttribute.toJSON(): Serializing an interleaved buffer attribute will de-interleave buffer data.");let e=[];for(let n=0;n<this.count;n++){let s=n*this.data.stride+this.offset;for(let r=0;r<this.itemSize;r++)e.push(this.data.array[s+r])}return{itemSize:this.itemSize,type:this.array.constructor.name,array:e,normalized:this.normalized}}else return t.interleavedBuffers===void 0&&(t.interleavedBuffers={}),t.interleavedBuffers[this.data.uuid]===void 0&&(t.interleavedBuffers[this.data.uuid]=this.data.toJSON(t)),{isInterleavedBufferAttribute:!0,itemSize:this.itemSize,data:this.data.uuid,offset:this.offset,normalized:this.normalized}}_denormalize(t){let e=this._normalizationScale;return e!==void 0?Math.max(t/e,-1):gu(t,this.data.array)}_normalize(t){let e=this._normalizationScale;return e!==void 0?Math.round(t*e):xu(t,this.data.array)}},bh=new H,Ng=new H,Fg=new kt,oi=class{constructor(t=new H(1,0,0),e=0){this.isPlane=!0,this.normal=t,this.constant=e}set(t,e){return this.normal.copy(t),this.constant=e,this}setComponents(t,e,n,s){return this.normal.set(t,e,n),this.constant=s,this}setFromNormalAndCoplanarPoint(t,e){return this.normal.copy(t),this.constant=-e.dot(this.normal),this}setFromCoplanarPoints(t,e,n){let s=bh.subVectors(n,e).cross(Ng.subVectors(t,e)).normalize();return this.setFromNormalAndCoplanarPoint(s,t),this}copy(t){return this.normal.copy(t.normal),this.constant=t.constant,this}normalize(){let t=1/this.normal.length();return this.normal.multiplyScalar(t),this.constant*=t,this}negate(){return this.constant*=-1,this.normal.negate(),this}distanceToPoint(t){return this.normal.dot(t)+this.constant}distanceToSphere(t){return this.distanceToPoint(t.center)-t.radius}projectPoint(t,e){return e.copy(t).addScaledVector(this.normal,-this.distanceToPoint(t))}intersectLine(t,e,n=!0){let s=t.delta(bh),r=this.normal.dot(s);if(r===0)return this.distanceToPoint(t.start)===0?e.copy(t.start):null;let o=-(t.start.dot(this.normal)+this.constant)/r;return n===!0&&(o<0||o>1)?null:e.copy(t.start).addScaledVector(s,o)}intersectsLine(t){let e=this.distanceToPoint(t.start),n=this.distanceToPoint(t.end);return e<0&&n>0||n<0&&e>0}intersectsBox(t){return t.intersectsPlane(this)}intersectsSphere(t){return t.intersectsPlane(this)}coplanarPoint(t){return t.copy(this.normal).multiplyScalar(-this.constant)}applyMatrix4(t,e){let n=e||Fg.getNormalMatrix(t),s=this.coplanarPoint(bh).applyMatrix4(t),r=this.normal.applyMatrix3(n).normalize();return this.constant=-s.dot(r),this}translate(t){return this.constant-=t.dot(this.normal),this}equals(t){return t.normal.equals(this.normal)&&t.constant===this.constant}clone(){return new this.constructor().copy(this)}toJSON(){return{normal:this.normal.toArray(),constant:this.constant}}fromJSON(t){return this.normal.fromArray(t.normal),this.constant=t.constant,this}},Ug=0,Rn=class extends fi{constructor(){super(),this.isMaterial=!0,Object.defineProperty(this,"id",{value:Ug++}),this.uuid=yi(),this.name="",this.type="Material",this.blending=Dr,this.side=Kn,this.vertexColors=!1,this.opacity=1,this.transparent=!1,this.alphaHash=!1,this.blendSrc=qh,this.blendDst=Yh,this.blendEquation=Us,this.blendSrcAlpha=null,this.blendDstAlpha=null,this.blendEquationAlpha=null,this.blendColor=new Ft(0,0,0),this.blendAlpha=0,this.depthFunc=mr,this.depthTest=!0,this.depthWrite=!0,this.stencilWriteMask=255,this.stencilFunc=wp,this.stencilRef=0,this.stencilFuncMask=255,this.stencilFail=nc,this.stencilZFail=nc,this.stencilZPass=nc,this.stencilWrite=!1,this.clippingPlanes=null,this.clipIntersection=!1,this.clipShadows=!1,this.shadowSide=null,this.colorWrite=!0,this.precision=null,this.polygonOffset=!1,this.polygonOffsetFactor=0,this.polygonOffsetUnits=0,this.dithering=!1,this.alphaToCoverage=!1,this.premultipliedAlpha=!1,this.forceSinglePass=!1,this.allowOverride=!0,this.visible=!0,this.toneMapped=!0,this.userData={},this.version=0,this._alphaTest=0}get alphaTest(){return this._alphaTest}set alphaTest(t){this._alphaTest>0!=t>0&&this.version++,this._alphaTest=t}onBeforeRender(){}onBeforeCompile(){}customProgramCacheKey(){return this.onBeforeCompile.toString()}setValues(t){if(t!==void 0)for(let e in t){let n=t[e];if(n===void 0){Pt(`Material: parameter '${e}' has value of undefined.`);continue}let s=this[e];if(s===void 0){Pt(`Material: '${e}' is not a property of THREE.${this.type}.`);continue}s&&s.isColor?s.set(n):s&&s.isVector2&&n&&n.isVector2||s&&s.isEuler&&n&&n.isEuler||s&&s.isVector3&&n&&n.isVector3?s.copy(n):this[e]=n}}toJSON(t){let e=t===void 0||typeof t=="string";e&&(t={textures:{},images:{}});let n={metadata:{version:4.7,type:"Material",generator:"Material.toJSON"}};n.uuid=this.uuid,n.type=this.type,n.blending=this.blending,n.side=this.side,n.shadowSide=this.shadowSide,n.vertexColors=this.vertexColors,n.opacity=this.opacity,n.transparent=this.transparent,n.blendSrc=this.blendSrc,n.blendDst=this.blendDst,n.blendEquation=this.blendEquation,n.blendSrcAlpha=this.blendSrcAlpha,n.blendDstAlpha=this.blendDstAlpha,n.blendEquationAlpha=this.blendEquationAlpha,n.blendColor=this.blendColor.getHex(),n.blendAlpha=this.blendAlpha,n.depthFunc=this.depthFunc,n.depthTest=this.depthTest,n.depthWrite=this.depthWrite,n.colorWrite=this.colorWrite,n.clipIntersection=this.clipIntersection,n.clipShadows=this.clipShadows,n.stencilWriteMask=this.stencilWriteMask,n.stencilFunc=this.stencilFunc,n.stencilRef=this.stencilRef,n.stencilFuncMask=this.stencilFuncMask,n.stencilFail=this.stencilFail,n.stencilZFail=this.stencilZFail,n.stencilZPass=this.stencilZPass,n.stencilWrite=this.stencilWrite,n.polygonOffset=this.polygonOffset,n.polygonOffsetFactor=this.polygonOffsetFactor,n.polygonOffsetUnits=this.polygonOffsetUnits,n.dithering=this.dithering,n.alphaTest=this.alphaTest,n.alphaHash=this.alphaHash,n.alphaToCoverage=this.alphaToCoverage,n.premultipliedAlpha=this.premultipliedAlpha,n.forceSinglePass=this.forceSinglePass,n.allowOverride=this.allowOverride,n.visible=this.visible,n.toneMapped=this.toneMapped,n.name=this.name,this.color&&this.color.isColor&&(n.color=this.color.getHex()),this.roughness!==void 0&&(n.roughness=this.roughness),this.metalness!==void 0&&(n.metalness=this.metalness),this.sheen!==void 0&&(n.sheen=this.sheen),this.sheenColor&&this.sheenColor.isColor&&(n.sheenColor=this.sheenColor.getHex()),this.sheenRoughness!==void 0&&(n.sheenRoughness=this.sheenRoughness),this.emissive&&this.emissive.isColor&&(n.emissive=this.emissive.getHex()),this.emissiveIntensity!==void 0&&(n.emissiveIntensity=this.emissiveIntensity),this.specular&&this.specular.isColor&&(n.specular=this.specular.getHex()),this.specularIntensity!==void 0&&(n.specularIntensity=this.specularIntensity),this.specularColor&&this.specularColor.isColor&&(n.specularColor=this.specularColor.getHex()),this.shininess!==void 0&&(n.shininess=this.shininess),this.clearcoat!==void 0&&(n.clearcoat=this.clearcoat),this.clearcoatRoughness!==void 0&&(n.clearcoatRoughness=this.clearcoatRoughness),this.diffuseRoughness!==void 0&&(n.diffuseRoughness=this.diffuseRoughness),this.diffuseRoughnessMap&&this.diffuseRoughnessMap.isTexture&&(n.diffuseRoughnessMap=this.diffuseRoughnessMap.toJSON(t).uuid),this.clearcoatMap&&this.clearcoatMap.isTexture&&(n.clearcoatMap=this.clearcoatMap.toJSON(t).uuid),this.clearcoatRoughnessMap&&this.clearcoatRoughnessMap.isTexture&&(n.clearcoatRoughnessMap=this.clearcoatRoughnessMap.toJSON(t).uuid),this.clearcoatNormalMap&&this.clearcoatNormalMap.isTexture&&(n.clearcoatNormalMap=this.clearcoatNormalMap.toJSON(t).uuid,n.clearcoatNormalScale=this.clearcoatNormalScale.toArray()),this.sheenColorMap&&this.sheenColorMap.isTexture&&(n.sheenColorMap=this.sheenColorMap.toJSON(t).uuid),this.sheenRoughnessMap&&this.sheenRoughnessMap.isTexture&&(n.sheenRoughnessMap=this.sheenRoughnessMap.toJSON(t).uuid),this.dispersion!==void 0&&(n.dispersion=this.dispersion),this.retroreflectivity!==void 0&&(n.retroreflectivity=this.retroreflectivity),this.iridescence!==void 0&&(n.iridescence=this.iridescence),this.iridescenceIOR!==void 0&&(n.iridescenceIOR=this.iridescenceIOR),this.iridescenceThicknessMinimum!==void 0&&(n.iridescenceThicknessMinimum=this.iridescenceThicknessMinimum),this.iridescenceThicknessMaximum!==void 0&&(n.iridescenceThicknessMaximum=this.iridescenceThicknessMaximum),this.iridescenceMap&&this.iridescenceMap.isTexture&&(n.iridescenceMap=this.iridescenceMap.toJSON(t).uuid),this.iridescenceThicknessMap&&this.iridescenceThicknessMap.isTexture&&(n.iridescenceThicknessMap=this.iridescenceThicknessMap.toJSON(t).uuid),this.anisotropy!==void 0&&(n.anisotropy=this.anisotropy),this.anisotropyRotation!==void 0&&(n.anisotropyRotation=this.anisotropyRotation),this.anisotropyMap&&this.anisotropyMap.isTexture&&(n.anisotropyMap=this.anisotropyMap.toJSON(t).uuid),this.map&&this.map.isTexture&&(n.map=this.map.toJSON(t).uuid),this.matcap&&this.matcap.isTexture&&(n.matcap=this.matcap.toJSON(t).uuid),this.alphaMap&&this.alphaMap.isTexture&&(n.alphaMap=this.alphaMap.toJSON(t).uuid),this.lightMap&&this.lightMap.isTexture&&(n.lightMap=this.lightMap.toJSON(t).uuid,n.lightMapIntensity=this.lightMapIntensity),this.aoMap&&this.aoMap.isTexture&&(n.aoMap=this.aoMap.toJSON(t).uuid,n.aoMapIntensity=this.aoMapIntensity),this.bumpMap&&this.bumpMap.isTexture&&(n.bumpMap=this.bumpMap.toJSON(t).uuid,n.bumpScale=this.bumpScale),this.normalMap&&this.normalMap.isTexture&&(n.normalMap=this.normalMap.toJSON(t).uuid,n.normalMapType=this.normalMapType,n.normalScale=this.normalScale.toArray()),this.displacementMap&&this.displacementMap.isTexture&&(n.displacementMap=this.displacementMap.toJSON(t).uuid,n.displacementScale=this.displacementScale,n.displacementBias=this.displacementBias),this.roughnessMap&&this.roughnessMap.isTexture&&(n.roughnessMap=this.roughnessMap.toJSON(t).uuid),this.metalnessMap&&this.metalnessMap.isTexture&&(n.metalnessMap=this.metalnessMap.toJSON(t).uuid),this.emissiveMap&&this.emissiveMap.isTexture&&(n.emissiveMap=this.emissiveMap.toJSON(t).uuid),this.specularMap&&this.specularMap.isTexture&&(n.specularMap=this.specularMap.toJSON(t).uuid),this.specularIntensityMap&&this.specularIntensityMap.isTexture&&(n.specularIntensityMap=this.specularIntensityMap.toJSON(t).uuid),this.specularColorMap&&this.specularColorMap.isTexture&&(n.specularColorMap=this.specularColorMap.toJSON(t).uuid),this.envMap&&this.envMap.isTexture&&(n.envMap=this.envMap.toJSON(t).uuid,this.combine!==void 0&&(n.combine=this.combine)),this.envMapRotation!==void 0&&(n.envMapRotation=this.envMapRotation.toArray()),this.envMapIntensity!==void 0&&(n.envMapIntensity=this.envMapIntensity),this.reflectivity!==void 0&&(n.reflectivity=this.reflectivity),this.refractionRatio!==void 0&&(n.refractionRatio=this.refractionRatio),this.gradientMap&&this.gradientMap.isTexture&&(n.gradientMap=this.gradientMap.toJSON(t).uuid),this.transmission!==void 0&&(n.transmission=this.transmission),this.transmissionMap&&this.transmissionMap.isTexture&&(n.transmissionMap=this.transmissionMap.toJSON(t).uuid),this.thickness!==void 0&&(n.thickness=this.thickness),this.thicknessMap&&this.thicknessMap.isTexture&&(n.thicknessMap=this.thicknessMap.toJSON(t).uuid),this.attenuationDistance!==void 0&&(n.attenuationDistance=this.attenuationDistance),this.attenuationColor!==void 0&&(n.attenuationColor=this.attenuationColor.getHex()),this.size!==void 0&&(n.size=this.size),this.sizeAttenuation!==void 0&&(n.sizeAttenuation=this.sizeAttenuation),Array.isArray(this.clippingPlanes)&&this.clippingPlanes.length>0&&(n.clippingPlanes=this.clippingPlanes.map(r=>r.toJSON())),this.rotation!==void 0&&(n.rotation=this.rotation),this.depthPacking!==void 0&&(n.depthPacking=this.depthPacking),this.linewidth!==void 0&&(n.linewidth=this.linewidth),this.linecap!==void 0&&(n.linecap=this.linecap),this.linejoin!==void 0&&(n.linejoin=this.linejoin),this.dashSize!==void 0&&(n.dashSize=this.dashSize),this.gapSize!==void 0&&(n.gapSize=this.gapSize),this.scale!==void 0&&(n.scale=this.scale),this.wireframe!==void 0&&(n.wireframe=this.wireframe),this.wireframeLinewidth!==void 0&&(n.wireframeLinewidth=this.wireframeLinewidth),this.wireframeLinecap!==void 0&&(n.wireframeLinecap=this.wireframeLinecap),this.wireframeLinejoin!==void 0&&(n.wireframeLinejoin=this.wireframeLinejoin),this.flatShading!==void 0&&(n.flatShading=this.flatShading),this.fog!==void 0&&(n.fog=this.fog),Object.keys(this.userData).length>0&&(n.userData=this.userData);function s(r){let o=[];for(let a in r){let c=r[a];delete c.metadata,o.push(c)}return o}if(e){let r=s(t.textures),o=s(t.images);r.length>0&&(n.textures=r),o.length>0&&(n.images=o)}return n}fromJSON(t,e){if(t.uuid!==void 0&&(this.uuid=t.uuid),t.name!==void 0&&(this.name=t.name),t.color!==void 0&&this.color!==void 0&&this.color.setHex(t.color),t.roughness!==void 0&&(this.roughness=t.roughness),t.metalness!==void 0&&(this.metalness=t.metalness),t.sheen!==void 0&&(this.sheen=t.sheen),t.sheenColor!==void 0&&(this.sheenColor=new Ft().setHex(t.sheenColor)),t.sheenRoughness!==void 0&&(this.sheenRoughness=t.sheenRoughness),t.emissive!==void 0&&this.emissive!==void 0&&this.emissive.setHex(t.emissive),t.specular!==void 0&&this.specular!==void 0&&this.specular.setHex(t.specular),t.specularIntensity!==void 0&&(this.specularIntensity=t.specularIntensity),t.specularColor!==void 0&&this.specularColor!==void 0&&this.specularColor.setHex(t.specularColor),t.shininess!==void 0&&(this.shininess=t.shininess),t.clearcoat!==void 0&&(this.clearcoat=t.clearcoat),t.clearcoatRoughness!==void 0&&(this.clearcoatRoughness=t.clearcoatRoughness),t.diffuseRoughness!==void 0&&(this.diffuseRoughness=t.diffuseRoughness),t.dispersion!==void 0&&(this.dispersion=t.dispersion),t.retroreflectivity!==void 0&&(this.retroreflectivity=t.retroreflectivity),t.iridescence!==void 0&&(this.iridescence=t.iridescence),t.iridescenceIOR!==void 0&&(this.iridescenceIOR=t.iridescenceIOR),t.iridescenceThicknessMinimum!==void 0&&(this.iridescenceThicknessMinimum=t.iridescenceThicknessMinimum),t.iridescenceThicknessMaximum!==void 0&&(this.iridescenceThicknessMaximum=t.iridescenceThicknessMaximum),t.iridescenceThicknessRange!==void 0&&(this.iridescenceThicknessMinimum=t.iridescenceThicknessRange[0],this.iridescenceThicknessMaximum=t.iridescenceThicknessRange[1]),t.transmission!==void 0&&(this.transmission=t.transmission),t.thickness!==void 0&&(this.thickness=t.thickness),t.attenuationDistance!==void 0&&(this.attenuationDistance=t.attenuationDistance),t.attenuationColor!==void 0&&this.attenuationColor!==void 0&&this.attenuationColor.setHex(t.attenuationColor),t.anisotropy!==void 0&&(this.anisotropy=t.anisotropy),t.anisotropyRotation!==void 0&&(this.anisotropyRotation=t.anisotropyRotation),t.fog!==void 0&&(this.fog=t.fog),t.flatShading!==void 0&&(this.flatShading=t.flatShading),t.blending!==void 0&&(this.blending=t.blending),t.combine!==void 0&&(this.combine=t.combine),t.side!==void 0&&(this.side=t.side),t.shadowSide!==void 0&&(this.shadowSide=t.shadowSide),t.opacity!==void 0&&(this.opacity=t.opacity),t.transparent!==void 0&&(this.transparent=t.transparent),t.alphaTest!==void 0&&(this.alphaTest=t.alphaTest),t.alphaHash!==void 0&&(this.alphaHash=t.alphaHash),t.depthFunc!==void 0&&(this.depthFunc=t.depthFunc),t.depthTest!==void 0&&(this.depthTest=t.depthTest),t.depthWrite!==void 0&&(this.depthWrite=t.depthWrite),t.colorWrite!==void 0&&(this.colorWrite=t.colorWrite),t.clippingPlanes!==void 0&&(this.clippingPlanes=t.clippingPlanes.map(n=>new oi().fromJSON(n))),t.clipIntersection!==void 0&&(this.clipIntersection=t.clipIntersection),t.clipShadows!==void 0&&(this.clipShadows=t.clipShadows),t.depthPacking!==void 0&&(this.depthPacking=t.depthPacking),t.blendSrc!==void 0&&(this.blendSrc=t.blendSrc),t.blendDst!==void 0&&(this.blendDst=t.blendDst),t.blendEquation!==void 0&&(this.blendEquation=t.blendEquation),t.blendSrcAlpha!==void 0&&(this.blendSrcAlpha=t.blendSrcAlpha),t.blendDstAlpha!==void 0&&(this.blendDstAlpha=t.blendDstAlpha),t.blendEquationAlpha!==void 0&&(this.blendEquationAlpha=t.blendEquationAlpha),t.blendColor!==void 0&&this.blendColor!==void 0&&this.blendColor.setHex(t.blendColor),t.blendAlpha!==void 0&&(this.blendAlpha=t.blendAlpha),t.stencilWriteMask!==void 0&&(this.stencilWriteMask=t.stencilWriteMask),t.stencilFunc!==void 0&&(this.stencilFunc=t.stencilFunc),t.stencilRef!==void 0&&(this.stencilRef=t.stencilRef),t.stencilFuncMask!==void 0&&(this.stencilFuncMask=t.stencilFuncMask),t.stencilFail!==void 0&&(this.stencilFail=t.stencilFail),t.stencilZFail!==void 0&&(this.stencilZFail=t.stencilZFail),t.stencilZPass!==void 0&&(this.stencilZPass=t.stencilZPass),t.stencilWrite!==void 0&&(this.stencilWrite=t.stencilWrite),t.wireframe!==void 0&&(this.wireframe=t.wireframe),t.wireframeLinewidth!==void 0&&(this.wireframeLinewidth=t.wireframeLinewidth),t.wireframeLinecap!==void 0&&(this.wireframeLinecap=t.wireframeLinecap),t.wireframeLinejoin!==void 0&&(this.wireframeLinejoin=t.wireframeLinejoin),t.rotation!==void 0&&(this.rotation=t.rotation),t.linewidth!==void 0&&(this.linewidth=t.linewidth),t.linecap!==void 0&&(this.linecap=t.linecap),t.linejoin!==void 0&&(this.linejoin=t.linejoin),t.dashSize!==void 0&&(this.dashSize=t.dashSize),t.gapSize!==void 0&&(this.gapSize=t.gapSize),t.scale!==void 0&&(this.scale=t.scale),t.polygonOffset!==void 0&&(this.polygonOffset=t.polygonOffset),t.polygonOffsetFactor!==void 0&&(this.polygonOffsetFactor=t.polygonOffsetFactor),t.polygonOffsetUnits!==void 0&&(this.polygonOffsetUnits=t.polygonOffsetUnits),t.dithering!==void 0&&(this.dithering=t.dithering),t.alphaToCoverage!==void 0&&(this.alphaToCoverage=t.alphaToCoverage),t.premultipliedAlpha!==void 0&&(this.premultipliedAlpha=t.premultipliedAlpha),t.forceSinglePass!==void 0&&(this.forceSinglePass=t.forceSinglePass),t.allowOverride!==void 0&&(this.allowOverride=t.allowOverride),t.visible!==void 0&&(this.visible=t.visible),t.toneMapped!==void 0&&(this.toneMapped=t.toneMapped),t.userData!==void 0&&(this.userData=t.userData),t.vertexColors!==void 0&&(typeof t.vertexColors=="number"?this.vertexColors=t.vertexColors>0:this.vertexColors=t.vertexColors),t.size!==void 0&&(this.size=t.size),t.sizeAttenuation!==void 0&&(this.sizeAttenuation=t.sizeAttenuation),t.map!==void 0&&(this.map=e[t.map]||null),t.matcap!==void 0&&(this.matcap=e[t.matcap]||null),t.alphaMap!==void 0&&(this.alphaMap=e[t.alphaMap]||null),t.bumpMap!==void 0&&(this.bumpMap=e[t.bumpMap]||null),t.bumpScale!==void 0&&(this.bumpScale=t.bumpScale),t.normalMap!==void 0&&(this.normalMap=e[t.normalMap]||null),t.normalMapType!==void 0&&(this.normalMapType=t.normalMapType),t.normalScale!==void 0){let n=t.normalScale;Array.isArray(n)===!1&&(n=[n,n]),this.normalScale=new Kt().fromArray(n)}return t.displacementMap!==void 0&&(this.displacementMap=e[t.displacementMap]||null),t.displacementScale!==void 0&&(this.displacementScale=t.displacementScale),t.displacementBias!==void 0&&(this.displacementBias=t.displacementBias),t.roughnessMap!==void 0&&(this.roughnessMap=e[t.roughnessMap]||null),t.metalnessMap!==void 0&&(this.metalnessMap=e[t.metalnessMap]||null),t.emissiveMap!==void 0&&(this.emissiveMap=e[t.emissiveMap]||null),t.emissiveIntensity!==void 0&&(this.emissiveIntensity=t.emissiveIntensity),t.specularMap!==void 0&&(this.specularMap=e[t.specularMap]||null),t.specularIntensityMap!==void 0&&(this.specularIntensityMap=e[t.specularIntensityMap]||null),t.specularColorMap!==void 0&&(this.specularColorMap=e[t.specularColorMap]||null),t.envMap!==void 0&&(this.envMap=e[t.envMap]||null),t.envMapRotation!==void 0&&this.envMapRotation.fromArray(t.envMapRotation),t.envMapIntensity!==void 0&&(this.envMapIntensity=t.envMapIntensity),t.reflectivity!==void 0&&(this.reflectivity=t.reflectivity),t.refractionRatio!==void 0&&(this.refractionRatio=t.refractionRatio),t.lightMap!==void 0&&(this.lightMap=e[t.lightMap]||null),t.lightMapIntensity!==void 0&&(this.lightMapIntensity=t.lightMapIntensity),t.aoMap!==void 0&&(this.aoMap=e[t.aoMap]||null),t.aoMapIntensity!==void 0&&(this.aoMapIntensity=t.aoMapIntensity),t.gradientMap!==void 0&&(this.gradientMap=e[t.gradientMap]||null),t.clearcoatMap!==void 0&&(this.clearcoatMap=e[t.clearcoatMap]||null),t.clearcoatRoughnessMap!==void 0&&(this.clearcoatRoughnessMap=e[t.clearcoatRoughnessMap]||null),t.clearcoatNormalMap!==void 0&&(this.clearcoatNormalMap=e[t.clearcoatNormalMap]||null),t.clearcoatNormalScale!==void 0&&(this.clearcoatNormalScale=new Kt().fromArray(t.clearcoatNormalScale)),t.diffuseRoughnessMap!==void 0&&(this.diffuseRoughnessMap=e[t.diffuseRoughnessMap]||null),t.iridescenceMap!==void 0&&(this.iridescenceMap=e[t.iridescenceMap]||null),t.iridescenceThicknessMap!==void 0&&(this.iridescenceThicknessMap=e[t.iridescenceThicknessMap]||null),t.transmissionMap!==void 0&&(this.transmissionMap=e[t.transmissionMap]||null),t.thicknessMap!==void 0&&(this.thicknessMap=e[t.thicknessMap]||null),t.anisotropyMap!==void 0&&(this.anisotropyMap=e[t.anisotropyMap]||null),t.sheenColorMap!==void 0&&(this.sheenColorMap=e[t.sheenColorMap]||null),t.sheenRoughnessMap!==void 0&&(this.sheenRoughnessMap=e[t.sheenRoughnessMap]||null),this}clone(){return new this.constructor().copy(this)}copy(t){this.name=t.name,this.blending=t.blending,this.side=t.side,this.vertexColors=t.vertexColors,this.opacity=t.opacity,this.transparent=t.transparent,this.blendSrc=t.blendSrc,this.blendDst=t.blendDst,this.blendEquation=t.blendEquation,this.blendSrcAlpha=t.blendSrcAlpha,this.blendDstAlpha=t.blendDstAlpha,this.blendEquationAlpha=t.blendEquationAlpha,this.blendColor.copy(t.blendColor),this.blendAlpha=t.blendAlpha,this.depthFunc=t.depthFunc,this.depthTest=t.depthTest,this.depthWrite=t.depthWrite,this.stencilWriteMask=t.stencilWriteMask,this.stencilFunc=t.stencilFunc,this.stencilRef=t.stencilRef,this.stencilFuncMask=t.stencilFuncMask,this.stencilFail=t.stencilFail,this.stencilZFail=t.stencilZFail,this.stencilZPass=t.stencilZPass,this.stencilWrite=t.stencilWrite;let e=t.clippingPlanes,n=null;if(e!==null){let s=e.length;n=new Array(s);for(let r=0;r!==s;++r)n[r]=e[r].clone()}return this.clippingPlanes=n,this.clipIntersection=t.clipIntersection,this.clipShadows=t.clipShadows,this.shadowSide=t.shadowSide,this.colorWrite=t.colorWrite,this.precision=t.precision,this.polygonOffset=t.polygonOffset,this.polygonOffsetFactor=t.polygonOffsetFactor,this.polygonOffsetUnits=t.polygonOffsetUnits,this.dithering=t.dithering,this.alphaTest=t.alphaTest,this.alphaHash=t.alphaHash,this.alphaToCoverage=t.alphaToCoverage,this.premultipliedAlpha=t.premultipliedAlpha,this.forceSinglePass=t.forceSinglePass,this.allowOverride=t.allowOverride,this.visible=t.visible,this.toneMapped=t.toneMapped,this.userData=JSON.parse(JSON.stringify(t.userData)),this}dispose(){this.dispatchEvent({type:"dispose"})}set needsUpdate(t){t===!0&&this.version++}},Pi=new H,Sh=new H,Oa=new H,Ba=new H,Ps=class{constructor(t=new H,e=new H(0,0,-1)){this.origin=t,this.direction=e}set(t,e){return this.origin.copy(t),this.direction.copy(e),this}copy(t){return this.origin.copy(t.origin),this.direction.copy(t.direction),this}at(t,e){return e.copy(this.origin).addScaledVector(this.direction,t)}lookAt(t){return this.direction.copy(t).sub(this.origin).normalize(),this}recast(t){return this.origin.copy(this.at(t,Pi)),this}closestPointToPoint(t,e){e.subVectors(t,this.origin);let n=e.dot(this.direction);return n<0?e.copy(this.origin):e.copy(this.origin).addScaledVector(this.direction,n)}distanceToPoint(t){return Math.sqrt(this.distanceSqToPoint(t))}distanceSqToPoint(t){let e=Pi.subVectors(t,this.origin).dot(this.direction);return e<0?this.origin.distanceToSquared(t):(Pi.copy(this.origin).addScaledVector(this.direction,e),Pi.distanceToSquared(t))}distanceSqToSegment(t,e,n,s){Sh.copy(t).add(e).multiplyScalar(.5),Oa.copy(e).sub(t).normalize(),Ba.copy(this.origin).sub(Sh);let r=t.distanceTo(e)*.5,o=-this.direction.dot(Oa),a=Ba.dot(this.direction),c=-Ba.dot(Oa),l=Ba.lengthSq(),h=Math.abs(1-o*o),d,u,f,m;if(h>0)if(d=o*c-a,u=o*a-c,m=r*h,d>=0)if(u>=-m)if(u<=m){let y=1/h;d*=y,u*=y,f=d*(d+o*u+2*a)+u*(o*d+u+2*c)+l}else u=r,d=Math.max(0,-(o*u+a)),f=-d*d+u*(u+2*c)+l;else u=-r,d=Math.max(0,-(o*u+a)),f=-d*d+u*(u+2*c)+l;else u<=-m?(d=Math.max(0,-(-o*r+a)),u=d>0?-r:Math.min(Math.max(-r,-c),r),f=-d*d+u*(u+2*c)+l):u<=m?(d=0,u=Math.min(Math.max(-r,-c),r),f=u*(u+2*c)+l):(d=Math.max(0,-(o*r+a)),u=d>0?r:Math.min(Math.max(-r,-c),r),f=-d*d+u*(u+2*c)+l);else u=o>0?-r:r,d=Math.max(0,-(o*u+a)),f=-d*d+u*(u+2*c)+l;return n&&n.copy(this.origin).addScaledVector(this.direction,d),s&&s.copy(Sh).addScaledVector(Oa,u),f}intersectSphere(t,e){if(t.radius<0)return null;Pi.subVectors(t.center,this.origin);let n=Pi.dot(this.direction),s=Pi.dot(Pi)-n*n,r=t.radius*t.radius;if(s>r)return null;let o=Math.sqrt(r-s),a=n-o,c=n+o;return c<0?null:a<0?this.at(c,e):this.at(a,e)}intersectsSphere(t){return t.radius<0?!1:this.distanceSqToPoint(t.center)<=t.radius*t.radius}distanceToPlane(t){let e=t.normal.dot(this.direction);if(e===0)return t.distanceToPoint(this.origin)===0?0:null;let n=-(this.origin.dot(t.normal)+t.constant)/e;return n>=0?n:null}intersectPlane(t,e){let n=this.distanceToPlane(t);return n===null?null:this.at(n,e)}intersectsPlane(t){let e=t.distanceToPoint(this.origin);return e===0||t.normal.dot(this.direction)*e<0}intersectBox(t,e){let n,s,r,o,a,c,l=1/this.direction.x,h=1/this.direction.y,d=1/this.direction.z,u=this.origin;return l>=0?(n=(t.min.x-u.x)*l,s=(t.max.x-u.x)*l):(n=(t.max.x-u.x)*l,s=(t.min.x-u.x)*l),h>=0?(r=(t.min.y-u.y)*h,o=(t.max.y-u.y)*h):(r=(t.max.y-u.y)*h,o=(t.min.y-u.y)*h),n>o||r>s||((r>n||isNaN(n))&&(n=r),(o<s||isNaN(s))&&(s=o),d>=0?(a=(t.min.z-u.z)*d,c=(t.max.z-u.z)*d):(a=(t.max.z-u.z)*d,c=(t.min.z-u.z)*d),n>c||a>s)||((a>n||n!==n)&&(n=a),(c<s||s!==s)&&(s=c),s<0)?null:this.at(n>=0?n:s,e)}intersectsBox(t){return this.intersectBox(t,Pi)!==null}intersectTriangle(t,e,n,s,r){let o=this.origin,a=this.direction,c=a.x,l=a.y,h=a.z,d=t.x-o.x,u=t.y-o.y,f=t.z-o.z,m=e.x-o.x,y=e.y-o.y,p=e.z-o.z,g=n.x-o.x,x=n.y-o.y,M=n.z-o.z,v=Math.abs(c),E=Math.abs(l),w=Math.abs(h),_,b,P,C,L,D,I,A,U,O,B,$;if(v>=E&&v>=w?(P=c,D=d,U=m,$=g,c>=0?(_=l,b=h,C=u,L=f,I=y,A=p,O=x,B=M):(_=h,b=l,C=f,L=u,I=p,A=y,O=M,B=x)):E>=w?(P=l,D=u,U=y,$=x,l>=0?(_=h,b=c,C=f,L=d,I=p,A=m,O=M,B=g):(_=c,b=h,C=d,L=f,I=m,A=p,O=g,B=M)):(P=h,D=f,U=p,$=M,h>=0?(_=c,b=l,C=d,L=u,I=m,A=y,O=g,B=x):(_=l,b=c,C=u,L=d,I=y,A=m,O=x,B=g)),P===0)return null;let z=_/P,V=b/P,Z=1/P,ct=C-z*D,Tt=L-V*D,Y=I-z*U,Q=A-V*U,it=O-z*$,gt=B-V*$,ot=it*Q-gt*Y,Lt=ct*gt-Tt*it,re=Y*Tt-Q*ct;if(s){if(ot<0||Lt<0||re<0)return null}else if((ot<0||Lt<0||re<0)&&(ot>0||Lt>0||re>0))return null;let bt=ot+Lt+re;if(bt===0)return null;let jt=Z*(ot*D+Lt*U+re*$);return(bt>0?jt<0:jt>0)?null:this.at(jt/bt,r)}applyMatrix4(t){return this.origin.applyMatrix4(t),this.direction.transformDirection(t),this}equals(t){return t.origin.equals(this.origin)&&t.direction.equals(this.direction)}clone(){return new this.constructor().copy(this)}},pi=class extends Rn{constructor(t){super(),this.isMeshBasicMaterial=!0,this.type="MeshBasicMaterial",this.color=new Ft(16777215),this.map=null,this.lightMap=null,this.lightMapIntensity=1,this.aoMap=null,this.aoMapIntensity=1,this.specularMap=null,this.alphaMap=null,this.envMap=null,this.envMapRotation=new Ni,this.combine=Kh,this.reflectivity=1,this.refractionRatio=.98,this.wireframe=!1,this.wireframeLinewidth=1,this.wireframeLinecap="round",this.wireframeLinejoin="round",this.fog=!0,this.setValues(t)}copy(t){return super.copy(t),this.color.copy(t.color),this.map=t.map,this.lightMap=t.lightMap,this.lightMapIntensity=t.lightMapIntensity,this.aoMap=t.aoMap,this.aoMapIntensity=t.aoMapIntensity,this.specularMap=t.specularMap,this.alphaMap=t.alphaMap,this.envMap=t.envMap,this.envMapRotation.copy(t.envMapRotation),this.combine=t.combine,this.reflectivity=t.reflectivity,this.refractionRatio=t.refractionRatio,this.wireframe=t.wireframe,this.wireframeLinewidth=t.wireframeLinewidth,this.wireframeLinecap=t.wireframeLinecap,this.wireframeLinejoin=t.wireframeLinejoin,this.fog=t.fog,this}},Ef=new Bt,Ts=new Ps,ka=new En,Af=new H,za=new H,Ha=new H,Ga=new H,Th=new H,Va=new H,Rf=new H,Wa=new H,_n=class extends Te{constructor(t=new An,e=new pi){super(),this.isMesh=!0,this.type="Mesh",this.geometry=t,this.material=e,this.morphTargetDictionary=void 0,this.morphTargetInfluences=void 0,this.count=1,this.updateMorphTargets()}copy(t,e){return super.copy(t,e),t.morphTargetInfluences!==void 0?this.morphTargetInfluences=t.morphTargetInfluences.slice():this.morphTargetInfluences=void 0,t.morphTargetDictionary!==void 0?this.morphTargetDictionary=Object.assign({},t.morphTargetDictionary):this.morphTargetDictionary=void 0,this.material=Array.isArray(t.material)?t.material.slice():t.material,this.geometry=t.geometry,this}updateMorphTargets(){let e=this.geometry.morphAttributes,n=Object.keys(e);if(n.length>0){let s=e[n[0]];if(s!==void 0){this.morphTargetInfluences=[],this.morphTargetDictionary={};for(let r=0,o=s.length;r<o;r++){let a=s[r].name||String(r);this.morphTargetInfluences.push(0),this.morphTargetDictionary[a]=r}}}}getVertexPosition(t,e){let n=this.geometry,s=n.attributes.position,r=n.morphAttributes.position,o=n.morphTargetsRelative;e.fromBufferAttribute(s,t);let a=this.morphTargetInfluences;if(r&&a){Va.set(0,0,0);for(let c=0,l=r.length;c<l;c++){let h=a[c],d=r[c];h!==0&&(Th.fromBufferAttribute(d,t),o?Va.addScaledVector(Th,h):Va.addScaledVector(Th.sub(e),h))}e.add(Va)}return e}intersectsFrustum(t){return t.intersectsObject(this)}raycast(t,e){let n=this.geometry,s=this.material,r=this.matrixWorld;s!==void 0&&(n.boundingSphere===null&&n.computeBoundingSphere(),ka.copy(n.boundingSphere),ka.applyMatrix4(r),Ts.copy(t.ray).recast(t.near),!(ka.containsPoint(Ts.origin)===!1&&(Ts.intersectSphere(ka,Af)===null||Ts.origin.distanceToSquared(Af)>(t.far-t.near)**2))&&(Ef.copy(r).invert(),Ts.copy(t.ray).applyMatrix4(Ef),!(n.boundingBox!==null&&Ts.intersectsBox(n.boundingBox)===!1)&&this._computeIntersections(t,e,Ts)))}_computeIntersections(t,e,n){let s,r=this.geometry,o=this.material,a=r.index,c=r.attributes.position,l=r.attributes.uv,h=r.attributes.uv1,d=r.attributes.normal,u=r.groups,f=r.drawRange;if(a!==null)if(Array.isArray(o))for(let m=0,y=u.length;m<y;m++){let p=u[m],g=o[p.materialIndex],x=Math.max(p.start,f.start),M=Math.min(a.count,Math.min(p.start+p.count,f.start+f.count));for(let v=x,E=M;v<E;v+=3){let w=a.getX(v),_=a.getX(v+1),b=a.getX(v+2);s=Xa(this,g,t,n,l,h,d,w,_,b),s&&(s.faceIndex=Math.floor(v/3),s.face.materialIndex=p.materialIndex,e.push(s))}}else{let m=Math.max(0,f.start),y=Math.min(a.count,f.start+f.count);for(let p=m,g=y;p<g;p+=3){let x=a.getX(p),M=a.getX(p+1),v=a.getX(p+2);s=Xa(this,o,t,n,l,h,d,x,M,v),s&&(s.faceIndex=Math.floor(p/3),e.push(s))}}else if(c!==void 0)if(Array.isArray(o))for(let m=0,y=u.length;m<y;m++){let p=u[m],g=o[p.materialIndex],x=Math.max(p.start,f.start),M=Math.min(c.count,Math.min(p.start+p.count,f.start+f.count));for(let v=x,E=M;v<E;v+=3){let w=v,_=v+1,b=v+2;s=Xa(this,g,t,n,l,h,d,w,_,b),s&&(s.faceIndex=Math.floor(v/3),s.face.materialIndex=p.materialIndex,e.push(s))}}else{let m=Math.max(0,f.start),y=Math.min(c.count,f.start+f.count);for(let p=m,g=y;p<g;p+=3){let x=p,M=p+1,v=p+2;s=Xa(this,o,t,n,l,h,d,x,M,v),s&&(s.faceIndex=Math.floor(p/3),e.push(s))}}}};oo=new le,Cf=new le,Pf=new le,Bg=new le,If=new Bt,qa=new H,wh=new En,Lf=new Bt,Eh=new Ps,Mo=class extends _n{constructor(t,e){super(t,e),this.isSkinnedMesh=!0,this.type="SkinnedMesh",this.bindMode=Ph,this.bindMatrix=new Bt,this.bindMatrixInverse=new Bt,this.boundingBox=null,this.boundingSphere=null}computeBoundingBox(){let t=this.geometry;this.boundingBox===null&&(this.boundingBox=new xn),this.boundingBox.makeEmpty();let e=t.getAttribute("position");for(let n=0;n<e.count;n++)this.getVertexPosition(n,qa),this.boundingBox.expandByPoint(qa)}computeBoundingSphere(){let t=this.geometry;this.boundingSphere===null&&(this.boundingSphere=new En),this.boundingSphere.makeEmpty();let e=t.getAttribute("position");for(let n=0;n<e.count;n++)this.getVertexPosition(n,qa),this.boundingSphere.expandByPoint(qa)}copy(t,e){return super.copy(t,e),this.bindMode=t.bindMode,this.bindMatrix.copy(t.bindMatrix),this.bindMatrixInverse.copy(t.bindMatrixInverse),this.skeleton=t.skeleton,this.boundingBox=t.boundingBox!==null?t.boundingBox.clone():null,this.boundingSphere=t.boundingSphere!==null?t.boundingSphere.clone():null,this}raycast(t,e){let n=this.material,s=this.matrixWorld;n!==void 0&&(this.boundingSphere===null&&this.computeBoundingSphere(),wh.copy(this.boundingSphere),wh.applyMatrix4(s),t.ray.intersectsSphere(wh)!==!1&&(Lf.copy(s).invert(),Eh.copy(t.ray).applyMatrix4(Lf),!(this.boundingBox!==null&&Eh.intersectsBox(this.boundingBox)===!1)&&this._computeIntersections(t,e,Eh)))}getVertexPosition(t,e){return super.getVertexPosition(t,e),this.applyBoneTransform(t,e),e}bind(t,e){this.skeleton=t,e===void 0&&(this.updateMatrixWorld(!0),this.skeleton.calculateInverses(),e=this.matrixWorld),this.bindMatrix.copy(e),this.bindMatrixInverse.copy(e).invert()}pose(){this.skeleton.pose()}normalizeSkinWeights(){let t=new le,e=this.geometry.attributes.skinWeight;for(let n=0,s=e.count;n<s;n++){t.fromBufferAttribute(e,n);let r=1/t.manhattanLength();r!==1/0?t.multiplyScalar(r):t.set(1,0,0,0),e.setXYZW(n,t.x,t.y,t.z,t.w)}}updateMatrixWorld(t){super.updateMatrixWorld(t),this.bindMode===Ph?this.bindMatrixInverse.copy(this.matrixWorld).invert():this.bindMode===Mp?this.bindMatrixInverse.copy(this.bindMatrix).invert():Pt("SkinnedMesh: Unrecognized bindMode: "+this.bindMode)}applyBoneTransform(t,e){let n=this.skeleton,s=this.geometry;Cf.fromBufferAttribute(s.attributes.skinIndex,t),Pf.fromBufferAttribute(s.attributes.skinWeight,t),e.isVector4?(oo.copy(e),e.set(0,0,0,0)):(oo.set(e.x,e.y,e.z,1),e.set(0,0,0)),oo.applyMatrix4(this.bindMatrix);for(let r=0;r<4;r++){let o=Pf.getComponent(r);if(o!==0){let a=Cf.getComponent(r);If.multiplyMatrices(n.bones[a].matrixWorld,n.boneInverses[a]),e.addScaledVector(Bg.copy(oo).applyMatrix4(If),o)}}return e.isVector4&&(e.w=oo.w),e.applyMatrix4(this.bindMatrixInverse)}},Tr=class extends Te{constructor(){super(),this.isBone=!0,this.type="Bone"}},wr=class extends ze{constructor(t=null,e=1,n=1,s,r,o,a,c,l=Le,h=Le,d,u){super(null,o,a,c,l,h,s,r,d,u),this.isDataTexture=!0,this.image={data:t,width:e,height:n},this.generateMipmaps=!1,this.flipY=!1,this.unpackAlignment=1}},Df=new Bt,kg=new Bt,bo=class i{constructor(t=[],e=[]){this.uuid=yi(),this.bones=t.slice(0),this.boneInverses=e,this.boneMatrices=null,this.previousBoneMatrices=null,this.boneTexture=null,this.previousBoneTexture=null,this.init()}init(){let t=this.bones,e=this.boneInverses;if(this.boneMatrices=new Float32Array(t.length*16),e.length===0)this.calculateInverses();else if(t.length!==e.length){Pt("Skeleton: Number of inverse bone matrices does not match amount of bones."),this.boneInverses=[];for(let n=0,s=this.bones.length;n<s;n++)this.boneInverses.push(new Bt)}}calculateInverses(){this.boneInverses.length=0;for(let t=0,e=this.bones.length;t<e;t++){let n=new Bt;this.bones[t]&&n.copy(this.bones[t].matrixWorld).invert(),this.boneInverses.push(n)}}pose(){for(let t=0,e=this.bones.length;t<e;t++){let n=this.bones[t];n&&n.matrixWorld.copy(this.boneInverses[t]).invert()}for(let t=0,e=this.bones.length;t<e;t++){let n=this.bones[t];n&&(n.parent&&n.parent.isBone?(n.matrix.copy(n.parent.matrixWorld).invert(),n.matrix.multiply(n.matrixWorld)):n.matrix.copy(n.matrixWorld),n.matrix.decompose(n.position,n.quaternion,n.scale))}}update(){let t=this.bones,e=this.boneInverses,n=this.boneMatrices,s=this.boneTexture;for(let r=0,o=t.length;r<o;r++){let a=t[r]?t[r].matrixWorld:kg;Df.multiplyMatrices(a,e[r]),Df.toArray(n,r*16)}s!==null&&(s.needsUpdate=!0)}clone(){return new i(this.bones,this.boneInverses)}computeBoneTexture(){let t=Math.sqrt(this.bones.length*4);t=Math.ceil(t/4)*4,t=Math.max(t,4);let e=new Float32Array(t*t*4);e.set(this.boneMatrices);let n=new wr(e,t,t,Jn,Bn);return n.needsUpdate=!0,this.boneMatrices=e,this.boneTexture=n,this}getBoneByName(t){for(let e=0,n=this.bones.length;e<n;e++){let s=this.bones[e];if(s.name===t)return s}}dispose(){this.boneTexture!==null&&(this.boneTexture.dispose(),this.boneTexture=null),this.previousBoneTexture!==null&&(this.previousBoneTexture.dispose(),this.previousBoneTexture=null)}fromJSON(t,e){this.uuid=t.uuid;for(let n=0,s=t.bones.length;n<s;n++){let r=t.bones[n],o=e[r];o===void 0&&(Pt("Skeleton: No bone found with UUID:",r),o=new Tr),this.bones.push(o),this.boneInverses.push(new Bt().fromArray(t.boneInverses[n]))}return this.init(),this}toJSON(){let t={metadata:{version:4.7,type:"Skeleton",generator:"Skeleton.toJSON"},bones:[],boneInverses:[]};t.uuid=this.uuid;let e=this.bones,n=this.boneInverses;for(let s=0,r=e.length;s<r;s++){let o=e[s];t.bones.push(o.uuid);let a=n[s];t.boneInverses.push(a.toArray())}return t}},Fi=class extends Qe{constructor(t,e,n,s=1){super(t,e,n),this.isInstancedBufferAttribute=!0,this.meshPerAttribute=s}copy(t){return super.copy(t),this.meshPerAttribute=t.meshPerAttribute,this}toJSON(){let t=super.toJSON();return t.meshPerAttribute=this.meshPerAttribute,t.isInstancedBufferAttribute=!0,t}},hr=new Bt,Nf=new Bt,Ya=[],Ff=new xn,zg=new Bt,ao=new _n,co=new En,So=class extends _n{constructor(t,e,n){super(t,e),this.isInstancedMesh=!0,this.instanceMatrix=new Fi(new Float32Array(n*16),16),this.instanceColor=null,this.morphTexture=null,this.count=n,this.boundingBox=null,this.boundingSphere=null;for(let s=0;s<n;s++)this.setMatrixAt(s,zg)}computeBoundingBox(){let t=this.geometry,e=this.count;this.boundingBox===null&&(this.boundingBox=new xn),t.boundingBox===null&&t.computeBoundingBox(),this.boundingBox.makeEmpty();for(let n=0;n<e;n++)this.getMatrixAt(n,hr),Ff.copy(t.boundingBox).applyMatrix4(hr),this.boundingBox.union(Ff)}computeBoundingSphere(){let t=this.geometry,e=this.count;this.boundingSphere===null&&(this.boundingSphere=new En),t.boundingSphere===null&&t.computeBoundingSphere(),this.boundingSphere.makeEmpty();for(let n=0;n<e;n++)this.getMatrixAt(n,hr),co.copy(t.boundingSphere).applyMatrix4(hr),this.boundingSphere.union(co)}copy(t,e){return super.copy(t,e),this.instanceMatrix.copy(t.instanceMatrix),this.morphTexture=t.morphTexture!==null?t.morphTexture.clone():null,this.instanceColor=t.instanceColor!==null?t.instanceColor.clone():null,this.count=t.count,this.boundingBox=t.boundingBox!==null?t.boundingBox.clone():null,this.boundingSphere=t.boundingSphere!==null?t.boundingSphere.clone():null,this}getColorAt(t,e){return this.instanceColor===null?e.setRGB(1,1,1):e.fromArray(this.instanceColor.array,t*3)}getMatrixAt(t,e){return e.fromArray(this.instanceMatrix.array,t*16)}getMorphAt(t,e){let n=e.morphTargetInfluences,s=this.morphTexture.source.data.data,r=n.length+1,o=t*r+1;for(let a=0;a<n.length;a++)n[a]=s[o+a]}raycast(t,e){let n=this.matrixWorld,s=this.count;if(ao.geometry=this.geometry,ao.material=this.material,ao.material!==void 0&&(this.boundingSphere===null&&this.computeBoundingSphere(),co.copy(this.boundingSphere),co.applyMatrix4(n),t.ray.intersectsSphere(co)!==!1))for(let r=0;r<s;r++){this.getMatrixAt(r,hr),Nf.multiplyMatrices(n,hr),ao.matrixWorld=Nf,ao.raycast(t,Ya);for(let o=0,a=Ya.length;o<a;o++){let c=Ya[o];c.instanceId=r,c.object=this,e.push(c)}Ya.length=0}}setColorAt(t,e){return this.instanceColor===null&&(this.instanceColor=new Fi(new Float32Array(this.instanceMatrix.count*3).fill(1),3)),e.toArray(this.instanceColor.array,t*3),this}setMatrixAt(t,e){return e.toArray(this.instanceMatrix.array,t*16),this}setMorphAt(t,e){let n=e.morphTargetInfluences,s=n.length+1;this.morphTexture===null&&(this.morphTexture=new wr(new Float32Array(s*this.count),s,this.count,Dc,Bn));let r=this.morphTexture.source.data.data,o=0;for(let l=0;l<n.length;l++)o+=n[l];let a=this.geometry.morphTargetsRelative?1:1-o,c=s*t;return r[c]=a,r.set(n,c+1),this}updateMorphTargets(){}dispose(){super.dispose(),this.instanceMatrix.dispose(),this.instanceColor!==null&&this.instanceColor.dispose(),this.morphTexture!==null&&(this.morphTexture.dispose(),this.morphTexture=null)}},ws=new En,Hg=new Kt(.5,.5),Ka=new H,cs=class{constructor(t=new oi,e=new oi,n=new oi,s=new oi,r=new oi,o=new oi){this.planes=[t,e,n,s,r,o]}set(t,e,n,s,r,o){let a=this.planes;return a[0].copy(t),a[1].copy(e),a[2].copy(n),a[3].copy(s),a[4].copy(r),a[5].copy(o),this}copy(t){let e=this.planes;for(let n=0;n<6;n++)e[n].copy(t.planes[n]);return this}setFromProjectionMatrix(t,e=Yn,n=!1){let s=this.planes,r=t.elements,o=r[0],a=r[1],c=r[2],l=r[3],h=r[4],d=r[5],u=r[6],f=r[7],m=r[8],y=r[9],p=r[10],g=r[11],x=r[12],M=r[13],v=r[14],E=r[15];if(s[0].setComponents(l-o,f-h,g-m,E-x).normalize(),s[1].setComponents(l+o,f+h,g+m,E+x).normalize(),s[2].setComponents(l+a,f+d,g+y,E+M).normalize(),s[3].setComponents(l-a,f-d,g-y,E-M).normalize(),n)s[4].setComponents(c,u,p,v).normalize(),s[5].setComponents(l-c,f-u,g-p,E-v).normalize();else if(s[4].setComponents(l-c,f-u,g-p,E-v).normalize(),e===Yn)s[5].setComponents(l+c,f+u,g+p,E+v).normalize();else if(e===xr)s[5].setComponents(c,u,p,v).normalize();else throw new Error("THREE.Frustum.setFromProjectionMatrix(): Invalid coordinate system: "+e);return this}intersectsObject(t){if(t.boundingSphere!==void 0)t.boundingSphere===null&&t.computeBoundingSphere(),ws.copy(t.boundingSphere).applyMatrix4(t.matrixWorld);else{let e=t.geometry;e.boundingSphere===null&&e.computeBoundingSphere(),ws.copy(e.boundingSphere).applyMatrix4(t.matrixWorld)}return this.intersectsSphere(ws)}intersectsSprite(t){ws.center.set(0,0,0);let e=Hg.distanceTo(t.center);return ws.radius=.7071067811865476+e,ws.applyMatrix4(t.matrixWorld),this.intersectsSphere(ws)}intersectsSphere(t){let e=this.planes,n=t.center,s=-t.radius;for(let r=0;r<6;r++)if(e[r].distanceToPoint(n)<s)return!1;return!0}intersectsBox(t){let e=this.planes;for(let n=0;n<6;n++){let s=e[n];if(Ka.x=s.normal.x>0?t.max.x:t.min.x,Ka.y=s.normal.y>0?t.max.y:t.min.y,Ka.z=s.normal.z>0?t.max.z:t.min.z,s.distanceToPoint(Ka)<0)return!1}return!0}containsPoint(t){let e=this.planes;for(let n=0;n<6;n++)if(e[n].distanceToPoint(t)<0)return!1;return!0}clone(){return new this.constructor().copy(this)}},Uf=new Bt,fc=class i{constructor(){this.coordinateSystem=Yn,this._frustums=[],this._count=0}setFromArrayCamera(t){let e=t.cameras,n=this._frustums;for(let s=0;s<e.length;s++){let r=e[s];Uf.multiplyMatrices(r.projectionMatrix,r.matrixWorldInverse),n[s]===void 0&&(n[s]=new cs),n[s].setFromProjectionMatrix(Uf,r.coordinateSystem,r.reversedDepth)}return this._count=e.length,this}getFrustum(t){return this._frustums[t]}intersectsObject(t){let e=this._frustums;for(let n=0;n<this._count;n++)if(e[n].intersectsObject(t))return!0;return!1}intersectsSprite(t){let e=this._frustums;for(let n=0;n<this._count;n++)if(e[n].intersectsSprite(t))return!0;return!1}intersectsSphere(t){let e=this._frustums;for(let n=0;n<this._count;n++)if(e[n].intersectsSphere(t))return!0;return!1}intersectsBox(t){let e=this._frustums;for(let n=0;n<this._count;n++)if(e[n].intersectsBox(t))return!0;return!1}containsPoint(t){let e=this._frustums;for(let n=0;n<this._count;n++)if(e[n].containsPoint(t))return!0;return!1}copy(t){this.coordinateSystem=t.coordinateSystem;let e=this._frustums,n=t._frustums;for(let s=0;s<t._count;s++)e[s]===void 0&&(e[s]=new cs),e[s].copy(n[s]);return this._count=t._count,this}clone(){return new i().copy(this)}},Er=class extends Rn{constructor(t){super(),this.isLineBasicMaterial=!0,this.type="LineBasicMaterial",this.color=new Ft(16777215),this.map=null,this.linewidth=1,this.linecap="round",this.linejoin="round",this.fog=!0,this.setValues(t)}copy(t){return super.copy(t),this.color.copy(t.color),this.map=t.map,this.linewidth=t.linewidth,this.linecap=t.linecap,this.linejoin=t.linejoin,this.fog=t.fog,this}},pc=new H,mc=new H,Of=new Bt,lo=new Ps,Za=new En,Ah=new H,Bf=new H,Is=class extends Te{constructor(t=new An,e=new Er){super(),this.isLine=!0,this.type="Line",this.geometry=t,this.material=e,this.morphTargetDictionary=void 0,this.morphTargetInfluences=void 0,this.updateMorphTargets()}copy(t,e){return super.copy(t,e),t.morphTargetInfluences!==void 0?this.morphTargetInfluences=t.morphTargetInfluences.slice():this.morphTargetInfluences=void 0,t.morphTargetDictionary!==void 0?this.morphTargetDictionary=Object.assign({},t.morphTargetDictionary):this.morphTargetDictionary=void 0,this.material=Array.isArray(t.material)?t.material.slice():t.material,this.geometry=t.geometry,this}computeLineDistances(){let t=this.geometry;if(t.index===null){let e=t.attributes.position,n=[0];for(let s=1,r=e.count;s<r;s++)pc.fromBufferAttribute(e,s-1),mc.fromBufferAttribute(e,s),n[s]=n[s-1],n[s]+=pc.distanceTo(mc);t.setAttribute("lineDistance",new mn(n,1))}else Pt("Line.computeLineDistances(): Computation only possible with non-indexed BufferGeometry.");return this}intersectsFrustum(t){return t.intersectsObject(this)}raycast(t,e){let n=this.geometry,s=this.matrixWorld,r=t.params.Line.threshold,o=n.drawRange;if(n.boundingSphere===null&&n.computeBoundingSphere(),Za.copy(n.boundingSphere),Za.applyMatrix4(s),Za.radius+=r,t.ray.intersectsSphere(Za)===!1)return;Of.copy(s).invert(),lo.copy(t.ray).applyMatrix4(Of);let a=r/((this.scale.x+this.scale.y+this.scale.z)/3),c=a*a,l=this.isLineSegments?2:1,h=n.index,u=n.attributes.position;if(h!==null){let f=Math.max(0,o.start),m=Math.min(h.count,o.start+o.count);for(let y=f,p=m-1;y<p;y+=l){let g=h.getX(y),x=h.getX(y+1),M=$a(this,t,lo,c,g,x,y);M&&e.push(M)}if(this.isLineLoop){let y=h.getX(m-1),p=h.getX(f),g=$a(this,t,lo,c,y,p,m-1);g&&e.push(g)}}else{let f=Math.max(0,o.start),m=Math.min(u.count,o.start+o.count);for(let y=f,p=m-1;y<p;y+=l){let g=$a(this,t,lo,c,y,y+1,y);g&&e.push(g)}if(this.isLineLoop){let y=$a(this,t,lo,c,m-1,f,m-1);y&&e.push(y)}}}updateMorphTargets(){let e=this.geometry.morphAttributes,n=Object.keys(e);if(n.length>0){let s=e[n[0]];if(s!==void 0){this.morphTargetInfluences=[],this.morphTargetDictionary={};for(let r=0,o=s.length;r<o;r++){let a=s[r].name||String(r);this.morphTargetInfluences.push(0),this.morphTargetDictionary[a]=r}}}}};kf=new H,zf=new H,To=class extends Is{constructor(t,e){super(t,e),this.isLineSegments=!0,this.type="LineSegments"}computeLineDistances(){let t=this.geometry;if(t.index===null){let e=t.attributes.position,n=[];for(let s=0,r=e.count;s<r;s+=2)kf.fromBufferAttribute(e,s),zf.fromBufferAttribute(e,s+1),n[s]=s===0?0:n[s-1],n[s+1]=n[s]+kf.distanceTo(zf);t.setAttribute("lineDistance",new mn(n,1))}else Pt("LineSegments.computeLineDistances(): Computation only possible with non-indexed BufferGeometry.");return this}},wo=class extends Is{constructor(t,e){super(t,e),this.isLineLoop=!0,this.type="LineLoop"}},Ar=class extends Rn{constructor(t){super(),this.isPointsMaterial=!0,this.type="PointsMaterial",this.color=new Ft(16777215),this.map=null,this.alphaMap=null,this.size=1,this.sizeAttenuation=!0,this.fog=!0,this.setValues(t)}copy(t){return super.copy(t),this.color.copy(t.color),this.map=t.map,this.alphaMap=t.alphaMap,this.size=t.size,this.sizeAttenuation=t.sizeAttenuation,this.fog=t.fog,this}},Hf=new Bt,Fh=new Ps,Ja=new En,ja=new H,Eo=class extends Te{constructor(t=new An,e=new Ar){super(),this.isPoints=!0,this.type="Points",this.geometry=t,this.material=e,this.morphTargetDictionary=void 0,this.morphTargetInfluences=void 0,this.updateMorphTargets()}copy(t,e){return super.copy(t,e),t.morphTargetInfluences!==void 0?this.morphTargetInfluences=t.morphTargetInfluences.slice():this.morphTargetInfluences=void 0,t.morphTargetDictionary!==void 0?this.morphTargetDictionary=Object.assign({},t.morphTargetDictionary):this.morphTargetDictionary=void 0,this.material=Array.isArray(t.material)?t.material.slice():t.material,this.geometry=t.geometry,this}intersectsFrustum(t){return t.intersectsObject(this)}raycast(t,e){let n=this.geometry,s=this.matrixWorld,r=t.params.Points.threshold,o=n.drawRange;if(n.boundingSphere===null&&n.computeBoundingSphere(),Ja.copy(n.boundingSphere),Ja.applyMatrix4(s),Ja.radius+=r,t.ray.intersectsSphere(Ja)===!1)return;Hf.copy(s).invert(),Fh.copy(t.ray).applyMatrix4(Hf);let a=r/((this.scale.x+this.scale.y+this.scale.z)/3),c=a*a,l=n.index,d=n.attributes.position;if(l!==null){let u=Math.max(0,o.start),f=Math.min(l.count,o.start+o.count);for(let m=u,y=f;m<y;m++){let p=l.getX(m);ja.fromBufferAttribute(d,p),Gf(ja,p,c,s,t,e,this)}}else{let u=Math.max(0,o.start),f=Math.min(d.count,o.start+o.count);for(let m=u,y=f;m<y;m++)ja.fromBufferAttribute(d,m),Gf(ja,m,c,s,t,e,this)}}updateMorphTargets(){let e=this.geometry.morphAttributes,n=Object.keys(e);if(n.length>0){let s=e[n[0]];if(s!==void 0){this.morphTargetInfluences=[],this.morphTargetDictionary={};for(let r=0,o=s.length;r<o;r++){let a=s[r].name||String(r);this.morphTargetInfluences.push(0),this.morphTargetDictionary[a]=r}}}}};Ao=class extends ze{constructor(t=[],e=Os,n,s,r,o,a,c,l,h){super(t,e,n,s,r,o,a,c,l,h),this.isCubeTexture=!0,this.flipY=!1}get images(){return this.image}set images(t){this.image=t}},Ro=class extends ze{constructor(t,e,n,s,r,o,a,c,l){super(t,e,n,s,r,o,a,c,l),this.isCanvasTexture=!0,this.needsUpdate=!0}},Ui=class extends ze{constructor(t,e,n=ai,s,r,o,a=Le,c=Le,l,h=Di,d=1){if(h!==Di&&h!==Gi)throw new Error("THREE.DepthTexture: format must be either THREE.DepthFormat or THREE.DepthStencilFormat");let u={width:t,height:e,depth:d};super(u,s,r,o,a,c,h,n,l),this.isDepthTexture=!0,this.flipY=!1,this.generateMipmaps=!1,this.compareFunction=null}copy(t){return super.copy(t),this.source=new vr(Object.assign({},t.image)),this.compareFunction=t.compareFunction,this}toJSON(t){let e=super.toJSON(t);return e.compareFunction=this.compareFunction,e}},Co=class extends Ui{constructor(t,e=ai,n=Os,s,r,o=Le,a=Le,c,l=Di){let h={width:t,height:t,depth:1},d=[h,h,h,h,h,h];super(t,t,e,n,s,r,o,a,c,l),this.image=d,this.isCubeDepthTexture=!0,this.isCubeTexture=!0}get images(){return this.image}set images(t){this.image=t}},Po=class extends ze{constructor(t=null){super(),this.sourceTexture=t,this.isExternalTexture=!0}copy(t){return super.copy(t),this.sourceTexture=t.sourceTexture,this}},Rr=class i extends An{constructor(t=1,e=1,n=1,s=1,r=1,o=1){super(),this.type="BoxGeometry",this.parameters={width:t,height:e,depth:n,widthSegments:s,heightSegments:r,depthSegments:o};let a=this;s=Math.floor(s),r=Math.floor(r),o=Math.floor(o);let c=[],l=[],h=[],d=[],u=0,f=0;m("z","y","x",-1,-1,n,e,t,o,r,0),m("z","y","x",1,-1,n,e,-t,o,r,1),m("x","z","y",1,1,t,n,e,s,o,2),m("x","z","y",1,-1,t,n,-e,s,o,3),m("x","y","z",1,-1,t,e,n,s,r,4),m("x","y","z",-1,-1,t,e,-n,s,r,5),this.setIndex(c),this.setAttribute("position",new mn(l,3)),this.setAttribute("normal",new mn(h,3)),this.setAttribute("uv",new mn(d,2));function m(y,p,g,x,M,v,E,w,_,b,P){let C=v/_,L=E/b,D=v/2,I=E/2,A=w/2,U=_+1,O=b+1,B=0,$=0,z=new H;for(let V=0;V<O;V++){let Z=V*L-I;for(let ct=0;ct<U;ct++){let Tt=ct*C-D;z[y]=Tt*x,z[p]=Z*M,z[g]=A,l.push(z.x,z.y,z.z),z[y]=0,z[p]=0,z[g]=w>0?1:-1,h.push(z.x,z.y,z.z),d.push(ct/_),d.push(1-V/b),B+=1}}for(let V=0;V<b;V++)for(let Z=0;Z<_;Z++){let ct=u+Z+U*V,Tt=u+Z+U*(V+1),Y=u+(Z+1)+U*(V+1),Q=u+(Z+1)+U*V;c.push(ct,Tt,Q),c.push(Tt,Y,Q),$+=6}a.addGroup(f,$,P),f+=$,u+=B}}copy(t){return super.copy(t),this.parameters=Object.assign({},t.parameters),this}static fromJSON(t){return new i(t.width,t.height,t.depth,t.widthSegments,t.heightSegments,t.depthSegments)}},Io=class i extends An{constructor(t=1,e=1,n=1,s=1){super(),this.type="PlaneGeometry",this.parameters={width:t,height:e,widthSegments:n,heightSegments:s};let r=t/2,o=e/2,a=Math.floor(n),c=Math.floor(s),l=a+1,h=c+1,d=t/a,u=e/c,f=[],m=[],y=[],p=[];for(let g=0;g<h;g++){let x=g*u-o;for(let M=0;M<l;M++){let v=M*d-r;m.push(v,-x,0),y.push(0,0,1),p.push(M/a),p.push(1-g/c)}}for(let g=0;g<c;g++)for(let x=0;x<a;x++){let M=x+l*g,v=x+l*(g+1),E=x+1+l*(g+1),w=x+1+l*g;f.push(M,v,w),f.push(v,E,w)}this.setIndex(f),this.setAttribute("position",new mn(m,3)),this.setAttribute("normal",new mn(y,3)),this.setAttribute("uv",new mn(p,2))}copy(t){return super.copy(t),this.parameters=Object.assign({},t.parameters),this}static fromJSON(t){return new i(t.width,t.height,t.widthSegments,t.heightSegments)}};Up={clone:zs,merge:an},Vg=`void main() {
	gl_Position = projectionMatrix * modelViewMatrix * vec4( position, 1.0 );
}`,Wg=`void main() {
	gl_FragColor = vec4( 1.0, 0.0, 0.0, 1.0 );
}`,mi=class extends Rn{constructor(t){super(),this.isShaderMaterial=!0,this.type="ShaderMaterial",this.defines={},this.uniforms={},this.uniformsGroups=[],this.vertexShader=Vg,this.fragmentShader=Wg,this.linewidth=1,this.wireframe=!1,this.wireframeLinewidth=1,this.fog=!1,this.lights=!1,this.clipping=!1,this.forceSinglePass=!0,this.extensions={clipCullDistance:!1,multiDraw:!1},this.defaultAttributeValues={color:[1,1,1],uv:[0,0],uv1:[0,0]},this.index0AttributeName=void 0,this.uniformsNeedUpdate=!1,this.glslVersion=null,t!==void 0&&this.setValues(t)}copy(t){return super.copy(t),this.fragmentShader=t.fragmentShader,this.vertexShader=t.vertexShader,this.uniforms=zs(t.uniforms),this.uniformsGroups=Gg(t.uniformsGroups),this.defines=Object.assign({},t.defines),this.wireframe=t.wireframe,this.wireframeLinewidth=t.wireframeLinewidth,this.fog=t.fog,this.lights=t.lights,this.clipping=t.clipping,this.extensions=Object.assign({},t.extensions),this.glslVersion=t.glslVersion,this.defaultAttributeValues=Object.assign({},t.defaultAttributeValues),this.index0AttributeName=t.index0AttributeName,this.uniformsNeedUpdate=t.uniformsNeedUpdate,this}toJSON(t){let e=super.toJSON(t);e.glslVersion=this.glslVersion,e.uniforms={};for(let s in this.uniforms){let o=this.uniforms[s].value;o&&o.isTexture?e.uniforms[s]={type:"t",value:o.toJSON(t).uuid}:o&&o.isColor?e.uniforms[s]={type:"c",value:o.getHex()}:o&&o.isVector2?e.uniforms[s]={type:"v2",value:o.toArray()}:o&&o.isVector3?e.uniforms[s]={type:"v3",value:o.toArray()}:o&&o.isVector4?e.uniforms[s]={type:"v4",value:o.toArray()}:o&&o.isMatrix3?e.uniforms[s]={type:"m3",value:o.toArray()}:o&&o.isMatrix4?e.uniforms[s]={type:"m4",value:o.toArray()}:e.uniforms[s]={value:o}}Object.keys(this.defines).length>0&&(e.defines=this.defines),e.vertexShader=this.vertexShader,e.fragmentShader=this.fragmentShader,e.lights=this.lights,e.clipping=this.clipping;let n={};for(let s in this.extensions)this.extensions[s]===!0&&(n[s]=!0);return Object.keys(n).length>0&&(e.extensions=n),e}fromJSON(t,e){if(super.fromJSON(t,e),t.uniforms!==void 0)for(let n in t.uniforms){let s=t.uniforms[n];switch(this.uniforms[n]={},s.type){case"t":this.uniforms[n].value=e[s.value]||null;break;case"c":this.uniforms[n].value=new Ft().setHex(s.value);break;case"v2":this.uniforms[n].value=new Kt().fromArray(s.value);break;case"v3":this.uniforms[n].value=new H().fromArray(s.value);break;case"v4":this.uniforms[n].value=new le().fromArray(s.value);break;case"m3":this.uniforms[n].value=new kt().fromArray(s.value);break;case"m4":this.uniforms[n].value=new Bt().fromArray(s.value);break;default:this.uniforms[n].value=s.value}}if(t.defines!==void 0&&(this.defines=t.defines),t.vertexShader!==void 0&&(this.vertexShader=t.vertexShader),t.fragmentShader!==void 0&&(this.fragmentShader=t.fragmentShader),t.glslVersion!==void 0&&(this.glslVersion=t.glslVersion),t.extensions!==void 0)for(let n in t.extensions)this.extensions[n]=t.extensions[n];return t.lights!==void 0&&(this.lights=t.lights),t.clipping!==void 0&&(this.clipping=t.clipping),this}},gc=class extends mi{constructor(t){super(t),this.isRawShaderMaterial=!0,this.type="RawShaderMaterial"}},Ls=class extends Rn{constructor(t){super(),this.isMeshStandardMaterial=!0,this.type="MeshStandardMaterial",this.defines={STANDARD:""},this.color=new Ft(16777215),this.roughness=1,this.metalness=0,this.map=null,this.lightMap=null,this.lightMapIntensity=1,this.aoMap=null,this.aoMapIntensity=1,this.emissive=new Ft(0),this.emissiveIntensity=1,this.emissiveMap=null,this.bumpMap=null,this.bumpScale=1,this.normalMap=null,this.normalMapType=fl,this.normalScale=new Kt(1,1),this.displacementMap=null,this.displacementScale=1,this.displacementBias=0,this.roughnessMap=null,this.metalnessMap=null,this.alphaMap=null,this.envMap=null,this.envMapRotation=new Ni,this.envMapIntensity=1,this.wireframe=!1,this.wireframeLinewidth=1,this.wireframeLinecap="round",this.wireframeLinejoin="round",this.flatShading=!1,this.fog=!0,this.setValues(t)}copy(t){return super.copy(t),this.defines={STANDARD:""},this.color.copy(t.color),this.roughness=t.roughness,this.metalness=t.metalness,this.map=t.map,this.lightMap=t.lightMap,this.lightMapIntensity=t.lightMapIntensity,this.aoMap=t.aoMap,this.aoMapIntensity=t.aoMapIntensity,this.emissive.copy(t.emissive),this.emissiveMap=t.emissiveMap,this.emissiveIntensity=t.emissiveIntensity,this.bumpMap=t.bumpMap,this.bumpScale=t.bumpScale,this.normalMap=t.normalMap,this.normalMapType=t.normalMapType,this.normalScale.copy(t.normalScale),this.displacementMap=t.displacementMap,this.displacementScale=t.displacementScale,this.displacementBias=t.displacementBias,this.roughnessMap=t.roughnessMap,this.metalnessMap=t.metalnessMap,this.alphaMap=t.alphaMap,this.envMap=t.envMap,this.envMapRotation.copy(t.envMapRotation),this.envMapIntensity=t.envMapIntensity,this.wireframe=t.wireframe,this.wireframeLinewidth=t.wireframeLinewidth,this.wireframeLinecap=t.wireframeLinecap,this.wireframeLinejoin=t.wireframeLinejoin,this.flatShading=t.flatShading,this.fog=t.fog,this}},yn=class extends Ls{constructor(t){super(),this.isMeshPhysicalMaterial=!0,this.defines={STANDARD:"",PHYSICAL:""},this.type="MeshPhysicalMaterial",this.anisotropyRotation=0,this.anisotropyMap=null,this.clearcoatMap=null,this.clearcoatRoughness=0,this.clearcoatRoughnessMap=null,this.clearcoatNormalScale=new Kt(1,1),this.clearcoatNormalMap=null,this.diffuseRoughnessMap=null,this.ior=1.5,Object.defineProperty(this,"reflectivity",{get:function(){return Jt(2.5*(this.ior-1)/(this.ior+1),0,1)},set:function(e){this.ior=(1+.4*e)/(1-.4*e)}}),this.iridescenceMap=null,this.iridescenceIOR=1.3,this.iridescenceThicknessMinimum=100,this.iridescenceThicknessMaximum=400,this.iridescenceThicknessMap=null,this.sheenColor=new Ft(0),this.sheenColorMap=null,this.sheenRoughness=1,this.sheenRoughnessMap=null,this.transmissionMap=null,this.thickness=0,this.thicknessMap=null,this.attenuationDistance=1/0,this.attenuationColor=new Ft(1,1,1),this.specularIntensity=1,this.specularIntensityMap=null,this.specularColor=new Ft(1,1,1),this.specularColorMap=null,this._anisotropy=0,this._clearcoat=0,this._diffuseRoughness=0,this._dispersion=0,this._iridescence=0,this._retroreflectivity=0,this._sheen=0,this._transmission=0,this.setValues(t)}get anisotropy(){return this._anisotropy}set anisotropy(t){this._anisotropy>0!=t>0&&this.version++,this._anisotropy=t}get clearcoat(){return this._clearcoat}set clearcoat(t){this._clearcoat>0!=t>0&&this.version++,this._clearcoat=t}get diffuseRoughness(){return this._diffuseRoughness}set diffuseRoughness(t){this._diffuseRoughness>0!=t>0&&this.version++,this._diffuseRoughness=t}get iridescence(){return this._iridescence}set iridescence(t){this._iridescence>0!=t>0&&this.version++,this._iridescence=t}get dispersion(){return this._dispersion}set dispersion(t){this._dispersion>0!=t>0&&this.version++,this._dispersion=t}get retroreflectivity(){return this._retroreflectivity}set retroreflectivity(t){this._retroreflectivity>0!=t>0&&this.version++,this._retroreflectivity=t}get sheen(){return this._sheen}set sheen(t){this._sheen>0!=t>0&&this.version++,this._sheen=t}get transmission(){return this._transmission}set transmission(t){this._transmission>0!=t>0&&this.version++,this._transmission=t}get iridescenceThicknessRange(){return Es('MeshPhysicalMaterial: The "iridescenceThicknessRange" property has been replaced by "iridescenceThicknessMinimum" and "iridescenceThicknessMaximum".'),[this.iridescenceThicknessMinimum,this.iridescenceThicknessMaximum]}set iridescenceThicknessRange(t){Es('MeshPhysicalMaterial: The "iridescenceThicknessRange" property has been replaced by "iridescenceThicknessMinimum" and "iridescenceThicknessMaximum".'),this.iridescenceThicknessMinimum=t[0],this.iridescenceThicknessMaximum=t[1]}copy(t){return super.copy(t),this.defines={STANDARD:"",PHYSICAL:""},this.anisotropy=t.anisotropy,this.anisotropyRotation=t.anisotropyRotation,this.anisotropyMap=t.anisotropyMap,this.clearcoat=t.clearcoat,this.clearcoatMap=t.clearcoatMap,this.clearcoatRoughness=t.clearcoatRoughness,this.clearcoatRoughnessMap=t.clearcoatRoughnessMap,this.clearcoatNormalMap=t.clearcoatNormalMap,this.clearcoatNormalScale.copy(t.clearcoatNormalScale),this.diffuseRoughness=t.diffuseRoughness,this.diffuseRoughnessMap=t.diffuseRoughnessMap,this.dispersion=t.dispersion,this.ior=t.ior,this.iridescence=t.iridescence,this.iridescenceMap=t.iridescenceMap,this.iridescenceIOR=t.iridescenceIOR,this.iridescenceThicknessMinimum=t.iridescenceThicknessMinimum,this.iridescenceThicknessMaximum=t.iridescenceThicknessMaximum,this.iridescenceThicknessMap=t.iridescenceThicknessMap,this.retroreflectivity=t.retroreflectivity,this.sheen=t.sheen,this.sheenColor.copy(t.sheenColor),this.sheenColorMap=t.sheenColorMap,this.sheenRoughness=t.sheenRoughness,this.sheenRoughnessMap=t.sheenRoughnessMap,this.transmission=t.transmission,this.transmissionMap=t.transmissionMap,this.thickness=t.thickness,this.thicknessMap=t.thicknessMap,this.attenuationDistance=t.attenuationDistance,this.attenuationColor.copy(t.attenuationColor),this.specularIntensity=t.specularIntensity,this.specularIntensityMap=t.specularIntensityMap,this.specularColor.copy(t.specularColor),this.specularColorMap=t.specularColorMap,this}},xc=class extends Rn{constructor(t){super(),this.isMeshDepthMaterial=!0,this.type="MeshDepthMaterial",this.depthPacking=Sp,this.map=null,this.alphaMap=null,this.displacementMap=null,this.displacementScale=1,this.displacementBias=0,this.wireframe=!1,this.wireframeLinewidth=1,this.setValues(t)}copy(t){return super.copy(t),this.depthPacking=t.depthPacking,this.map=t.map,this.alphaMap=t.alphaMap,this.displacementMap=t.displacementMap,this.displacementScale=t.displacementScale,this.displacementBias=t.displacementBias,this.wireframe=t.wireframe,this.wireframeLinewidth=t.wireframeLinewidth,this}},_c=class extends Rn{constructor(t){super(),this.isMeshDistanceMaterial=!0,this.type="MeshDistanceMaterial",this.map=null,this.alphaMap=null,this.displacementMap=null,this.displacementScale=1,this.displacementBias=0,this.setValues(t)}copy(t){return super.copy(t),this.map=t.map,this.alphaMap=t.alphaMap,this.displacementMap=t.displacementMap,this.displacementScale=t.displacementScale,this.displacementBias=t.displacementBias,this}};gi=class{constructor(t,e,n,s){this.parameterPositions=t,this._cachedIndex=0,this.resultBuffer=s!==void 0?s:new e.constructor(n),this.sampleValues=e,this.valueSize=n,this.settings=null,this.DefaultSettings_={}}evaluate(t){let e=this.parameterPositions,n=this._cachedIndex,s=e[n],r=e[n-1];n:{t:{let o;e:{i:if(!(t<s)){for(let a=n+2;;){if(s===void 0){if(t<r)break i;return n=e.length,this._cachedIndex=n,this.copySampleValue_(n-1)}if(n===a)break;if(r=s,s=e[++n],t<s)break t}o=e.length;break e}if(!(t>=r)){let a=e[1];t<a&&(n=2,r=a);for(let c=n-2;;){if(r===void 0)return this._cachedIndex=0,this.copySampleValue_(0);if(n===c)break;if(s=r,r=e[--n-1],t>=r)break t}o=n,n=0;break e}break n}for(;n<o;){let a=n+o>>>1;t<e[a]?o=a:n=a+1}if(s=e[n],r=e[n-1],r===void 0)return this._cachedIndex=0,this.copySampleValue_(0);if(s===void 0)return n=e.length,this._cachedIndex=n,this.copySampleValue_(n-1)}this._cachedIndex=n,this.intervalChanged_(n,r,s)}return this.interpolate_(n,r,t,s)}getSettings_(){return this.settings||this.DefaultSettings_}copySampleValue_(t){let e=this.resultBuffer,n=this.sampleValues,s=this.valueSize,r=t*s;for(let o=0;o!==s;++o)e[o]=n[r+o];return e}interpolate_(){throw new Error("THREE.Interpolant: Call to abstract method.")}intervalChanged_(){}},yc=class extends gi{constructor(t,e,n,s){super(t,e,n,s),this._weightPrev=-0,this._offsetPrev=-0,this._weightNext=-0,this._offsetNext=-0,this.DefaultSettings_={endingStart:Lh,endingEnd:Lh}}intervalChanged_(t,e,n){let s=this.parameterPositions,r=t-2,o=t+1,a=s[r],c=s[o];if(a===void 0)switch(this.getSettings_().endingStart){case Dh:r=t,a=2*e-n;break;case Nh:r=s.length-2,a=e+s[r]-s[r+1];break;default:r=t,a=n}if(c===void 0)switch(this.getSettings_().endingEnd){case Dh:o=t,c=2*n-e;break;case Nh:o=1,c=n+s[1]-s[0];break;default:o=t-1,c=e}let l=(n-e)*.5,h=this.valueSize;this._weightPrev=l/(e-a),this._weightNext=l/(c-n),this._offsetPrev=r*h,this._offsetNext=o*h}interpolate_(t,e,n,s){let r=this.resultBuffer,o=this.sampleValues,a=this.valueSize,c=t*a,l=c-a,h=this._offsetPrev,d=this._offsetNext,u=this._weightPrev,f=this._weightNext,m=(n-e)/(s-e),y=m*m,p=y*m,g=-u*p+2*u*y-u*m,x=(1+u)*p+(-1.5-2*u)*y+(-.5+u)*m+1,M=(-1-f)*p+(1.5+f)*y+.5*m,v=f*p-f*y;for(let E=0;E!==a;++E)r[E]=g*o[h+E]+x*o[l+E]+M*o[c+E]+v*o[d+E];return r}},vc=class extends gi{constructor(t,e,n,s){super(t,e,n,s)}interpolate_(t,e,n,s){let r=this.resultBuffer,o=this.sampleValues,a=this.valueSize,c=t*a,l=c-a,h=(n-e)/(s-e),d=1-h;for(let u=0;u!==a;++u)r[u]=o[l+u]*d+o[c+u]*h;return r}},Mc=class extends gi{constructor(t,e,n,s){super(t,e,n,s)}interpolate_(t){return this.copySampleValue_(t-1)}},bc=class extends gi{interpolate_(t,e,n,s){let r=this.resultBuffer,o=this.sampleValues,a=this.valueSize,c=t*a,l=c-a,h=this.inTangents,d=this.outTangents;if(!h||!d){let m=(n-e)/(s-e),y=1-m;for(let p=0;p!==a;++p)r[p]=o[l+p]*y+o[c+p]*m;return r}let u=a*2,f=t-1;for(let m=0;m!==a;++m){let y=o[l+m],p=o[c+m],g=f*u+m*2,x=d[g],M=d[g+1],v=t*u+m*2,E=h[v],w=h[v+1],_=Kg(n,e,x,E,s);r[m]=Op(_,y,M,w,p)}return r}};Cn=class{constructor(t,e,n,s){if(t===void 0)throw new Error("THREE.KeyframeTrack: track name is undefined");if(e===void 0||e.length===0)throw new Error("THREE.KeyframeTrack: no keyframes in track named "+t);this.name=t,this.times=rs(e,this.TimeBufferType),this.values=rs(n,this.ValueBufferType),this.setInterpolation(s||this.DefaultInterpolation)}static toJSON(t){let e=t.constructor,n;if(e.toJSON!==this.toJSON)n=e.toJSON(t);else{n={name:t.name,times:rs(t.times,Array),values:rs(t.values,Array)};let s=t.getInterpolation();s!==t.DefaultInterpolation&&(n.interpolation=s),ho(t.settings)&&(n.settings={inTangents:rs(t.settings.inTangents,Array),outTangents:rs(t.settings.outTangents,Array)})}return n.type=t.ValueTypeName,n}InterpolantFactoryMethodDiscrete(t){return new Mc(this.times,this.values,this.getValueSize(),t)}InterpolantFactoryMethodLinear(t){return new vc(this.times,this.values,this.getValueSize(),t)}InterpolantFactoryMethodSmooth(t){return new yc(this.times,this.values,this.getValueSize(),t)}InterpolantFactoryMethodBezier(t){let e=new bc(this.times,this.values,this.getValueSize(),t);return this.settings&&(e.inTangents=this.settings.inTangents,e.outTangents=this.settings.outTangents),e}setInterpolation(t){let e;switch(t){case As:e=this.InterpolantFactoryMethodDiscrete;break;case Rs:e=this.InterpolantFactoryMethodLinear;break;case ec:e=this.InterpolantFactoryMethodSmooth;break;case Ih:e=this.InterpolantFactoryMethodBezier;break}if(e===void 0){let n="unsupported interpolation for "+this.ValueTypeName+" keyframe track named "+this.name;if(this.createInterpolant===void 0)if(t!==this.DefaultInterpolation)this.setInterpolation(this.DefaultInterpolation);else throw new Error(n);return Pt("KeyframeTrack:",n),this}return this.createInterpolant=e,this}getInterpolation(){switch(this.createInterpolant){case this.InterpolantFactoryMethodDiscrete:return As;case this.InterpolantFactoryMethodLinear:return Rs;case this.InterpolantFactoryMethodSmooth:return ec;case this.InterpolantFactoryMethodBezier:return Ih}}getValueSize(){return this.values.length/this.times.length}shift(t){if(t!==0){let e=this.times;for(let n=0,s=e.length;n!==s;++n)e[n]+=t;ho(this.settings)&&(Xf(this.settings.inTangents,t),Xf(this.settings.outTangents,t))}return this}scale(t){if(t!==1){let e=this.times;for(let n=0,s=e.length;n!==s;++n)e[n]*=t;ho(this.settings)&&(qf(this.settings.inTangents,t),qf(this.settings.outTangents,t))}return this}trim(t,e){let n=this.times,s=n.length,r=0,o=s-1;for(;r!==s&&n[r]<t;)++r;for(;o!==-1&&n[o]>e;)--o;if(++o,r!==0||o!==s){r>=o&&(o=Math.max(o,1),r=o-1);let a=this.getValueSize();this.times=n.slice(r,o),this.values=this.values.slice(r*a,o*a)}return this}validate(){let t=!0,e=this.getValueSize();e-Math.floor(e)!==0&&(Ot("KeyframeTrack: Invalid value size in track.",this),t=!1);let n=this.times,s=this.values,r=n.length;r===0&&(Ot("KeyframeTrack: Track is empty.",this),t=!1);let o=null;for(let a=0;a!==r;a++){let c=n[a];if(typeof c=="number"&&isNaN(c)){Ot("KeyframeTrack: Time is not a valid number.",this,a,c),t=!1;break}if(o!==null&&o>c){Ot("KeyframeTrack: Out of order keys.",this,a,c,o),t=!1;break}o=c}if(s!==void 0&&rg(s))for(let a=0,c=s.length;a!==c;++a){let l=s[a];if(isNaN(l)){Ot("KeyframeTrack: Value is not a valid number.",this,a,l),t=!1;break}}return t}optimize(){let t=this.times.slice(),e=this.values.slice(),n=this.getValueSize(),s=this.getInterpolation()===ec,r=t.length-1,o=1;for(let a=1;a<r;++a){let c=!1,l=t[a],h=t[a+1];if(l!==h&&(a!==1||l!==t[0]))if(s)c=!0;else{let d=a*n,u=d-n,f=d+n;for(let m=0;m!==n;++m){let y=e[d+m];if(y!==e[u+m]||y!==e[f+m]){c=!0;break}}}if(c){if(a!==o){t[o]=t[a];let d=a*n,u=o*n;for(let f=0;f!==n;++f)e[u+f]=e[d+f]}++o}}if(r>0){t[o]=t[r];for(let a=r*n,c=o*n,l=0;l!==n;++l)e[c+l]=e[a+l];++o}return o!==t.length?(this.times=t.slice(0,o),this.values=e.slice(0,o*n)):(this.times=t,this.values=e),this}clone(){let t=this.times.slice(),e=this.values.slice(),n=this.constructor,s=new n(this.name,t,e);return s.createInterpolant=this.createInterpolant,ho(this.settings)&&(s.settings={inTangents:this.settings.inTangents.slice(),outTangents:this.settings.outTangents.slice()}),s}};Cn.prototype.ValueTypeName="";Cn.prototype.TimeBufferType=Float32Array;Cn.prototype.ValueBufferType=Float32Array;Cn.prototype.DefaultInterpolation=Rs;Oi=class extends Cn{constructor(t,e,n){super(t,e,n)}};Oi.prototype.ValueTypeName="bool";Oi.prototype.ValueBufferType=Array;Oi.prototype.DefaultInterpolation=As;Oi.prototype.InterpolantFactoryMethodLinear=void 0;Oi.prototype.InterpolantFactoryMethodSmooth=void 0;Lo=class extends Cn{constructor(t,e,n,s){super(t,e,n,s)}};Lo.prototype.ValueTypeName="color";Bi=class extends Cn{constructor(t,e,n,s){super(t,e,n,s)}};Bi.prototype.ValueTypeName="number";Sc=class extends gi{constructor(t,e,n,s){super(t,e,n,s)}interpolate_(t,e,n,s){let r=this.resultBuffer,o=this.sampleValues,a=this.valueSize,c=(n-e)/(s-e),l=t*a;for(let h=l+a;l!==h;l+=4)Un.slerpFlat(r,0,o,l-a,o,l,c);return r}},ki=class extends Cn{constructor(t,e,n,s){super(t,e,n,s)}InterpolantFactoryMethodLinear(t){return new Sc(this.times,this.values,this.getValueSize(),t)}};ki.prototype.ValueTypeName="quaternion";ki.prototype.InterpolantFactoryMethodSmooth=void 0;zi=class extends Cn{constructor(t,e,n){super(t,e,n)}};zi.prototype.ValueTypeName="string";zi.prototype.ValueBufferType=Array;zi.prototype.DefaultInterpolation=As;zi.prototype.InterpolantFactoryMethodLinear=void 0;zi.prototype.InterpolantFactoryMethodSmooth=void 0;ls=class extends Cn{constructor(t,e,n,s){super(t,e,n,s)}};ls.prototype.ValueTypeName="vector";Do=class{constructor(t="",e=-1,n=[],s=bp){this.name=t,this.tracks=n,this.duration=e,this.blendMode=s,this.uuid=yi(),this.userData={},this.duration<0&&this.resetDuration()}static parse(t){let e=[],n=t.tracks,s=1/(t.fps||1);for(let o=0,a=n.length;o!==a;++o)e.push($g(n[o]).scale(s));let r=new this(t.name,t.duration,e,t.blendMode);return r.uuid=t.uuid,r.userData=JSON.parse(t.userData||"{}"),r}static toJSON(t){let e=[],n=t.tracks,s={name:t.name,duration:t.duration,tracks:e,uuid:t.uuid,blendMode:t.blendMode,userData:JSON.stringify(t.userData)};for(let r=0,o=n.length;r!==o;++r)e.push(Cn.toJSON(n[r]));return s}static CreateFromMorphTargetSequence(t,e,n,s){let r=e.length,o=[];for(let a=0;a<r;a++){let c=[],l=[];c.push((a+r-1)%r,a,(a+1)%r),l.push(0,1,0);let h=Xg(c);c=Wf(c,1,h),l=Wf(l,1,h),!s&&c[0]===0&&(c.push(r),l.push(l[0])),o.push(new Bi(".morphTargetInfluences["+e[a].name+"]",c,l).scale(1/n))}return new this(t,-1,o)}static findByName(t,e){let n=t;if(!Array.isArray(t)){let s=t;n=s.geometry&&s.geometry.animations||s.animations}for(let s=0;s<n.length;s++)if(n[s].name===e)return n[s];return null}static CreateClipsFromMorphTargetSequences(t,e,n){let s={},r=/^([\w-]*?)([\d]+)$/;for(let a=0,c=t.length;a<c;a++){let l=t[a],h=l.name.match(r);if(h&&h.length>1){let d=h[1],u=s[d];u||(s[d]=u=[]),u.push(l)}}let o=[];for(let a in s)o.push(this.CreateFromMorphTargetSequence(a,s[a],e,n));return o}resetDuration(){let t=this.tracks,e=0;for(let n=0,s=t.length;n!==s;++n){let r=this.tracks[n];e=Math.max(e,r.times[r.times.length-1])}return this.duration=e,this}trim(){for(let t=0;t<this.tracks.length;t++)this.tracks[t].trim(0,this.duration);return this}validate(){let t=!0;for(let e=0;e<this.tracks.length;e++)t=t&&this.tracks[e].validate();return t}optimize(){for(let t=0;t<this.tracks.length;t++)this.tracks[t].optimize();return this}clone(){let t=[];for(let n=0;n<this.tracks.length;n++)t.push(this.tracks[n].clone());let e=new this.constructor(this.name,this.duration,t,this.blendMode);return e.userData=JSON.parse(JSON.stringify(this.userData)),e}toJSON(){return this.constructor.toJSON(this)}};di={enabled:!1,files:{},add:function(i,t){this.enabled!==!1&&(Yf(i)||(this.files[i]=t))},get:function(i){if(this.enabled!==!1&&!Yf(i))return this.files[i]},remove:function(i){delete this.files[i]},clear:function(){this.files={}}};Tc=class{constructor(t,e,n){let s=this,r=!1,o=0,a=0,c,l=[];this.onStart=void 0,this.onLoad=t,this.onProgress=e,this.onError=n,this._abortController=null,this.itemStart=function(h){a++,r===!1&&s.onStart!==void 0&&s.onStart(h,o,a),r=!0},this.itemEnd=function(h){o++,s.onProgress!==void 0&&s.onProgress(h,o,a),o===a&&(r=!1,s.onLoad!==void 0&&s.onLoad())},this.itemError=function(h){s.onError!==void 0&&s.onError(h)},this.resolveURL=function(h){return h=h.normalize("NFC"),c?c(h):h},this.setURLModifier=function(h){return c=h,this},this.addHandler=function(h,d){return l.push(h,d),this},this.removeHandler=function(h){let d=l.indexOf(h);return d!==-1&&l.splice(d,2),this},this.getHandler=function(h){for(let d=0,u=l.length;d<u;d+=2){let f=l[d],m=l[d+1];if(f.global&&(f.lastIndex=0),f.test(h))return m}return null},this.abort=function(){return this.abortController.abort(),this._abortController=null,this}}get abortController(){return this._abortController||(this._abortController=new AbortController),this._abortController}},Bp=new Tc,xi=class{constructor(t){this.manager=t!==void 0?t:Bp,this.crossOrigin="anonymous",this.withCredentials=!1,this.path="",this.resourcePath="",this.requestHeader={},this.priority="auto",this.cache="default",typeof __THREE_DEVTOOLS__<"u"&&__THREE_DEVTOOLS__.dispatchEvent(new CustomEvent("observe",{detail:this}))}load(){}loadAsync(t,e){let n=this;return new Promise(function(s,r){n.load(t,s,e,r)})}parse(){}setCrossOrigin(t){return this.crossOrigin=t,this}setWithCredentials(t){return this.withCredentials=t,this}setPath(t){return this.path=t,this}setResourcePath(t){return this.resourcePath=t,this}setRequestHeader(t){return this.requestHeader=t,this}setPriority(t){return this.priority=t,this}setCache(t){return this.cache=t,this}abort(){return this}};xi.DEFAULT_MATERIAL_NAME="__DEFAULT";Ii={},Uh=class extends Error{constructor(t,e){super(t),this.response=e}},Cr=class extends xi{constructor(t){super(t),this.mimeType="",this.responseType="",this._abortController=new AbortController}load(t,e,n,s){t===void 0&&(t=""),this.path!==void 0&&(t=this.path+t),t=this.manager.resolveURL(t);let r=di.get(`file:${t}`);if(r!==void 0){this.manager.itemStart(t),setTimeout(()=>{e&&e(r),this.manager.itemEnd(t)},0);return}if(Ii[t]!==void 0){Ii[t].push({onLoad:e,onProgress:n,onError:s});return}Ii[t]=[],Ii[t].push({onLoad:e,onProgress:n,onError:s});let o=new Request(t,{headers:new Headers(this.requestHeader),credentials:this.withCredentials?"include":"same-origin",priority:this.priority,cache:this.cache,signal:typeof AbortSignal.any=="function"?AbortSignal.any([this._abortController.signal,this.manager.abortController.signal]):this._abortController.signal}),a=this.mimeType,c=this.responseType;fetch(o).then(l=>{if(l.status===200||l.status===0){if(l.status===0&&Pt("FileLoader: HTTP Status 0 received."),typeof ReadableStream>"u"||l.body===void 0||l.body.getReader===void 0)return l;let h=Ii[t],d=l.body.getReader(),u=l.headers.get("X-File-Size")||l.headers.get("Content-Length"),f=u?parseInt(u):0,m=f!==0,y=0,p=new ReadableStream({start(g){x();function x(){d.read().then(({done:M,value:v})=>{if(M)g.close();else{y+=v.byteLength;let E=new ProgressEvent("progress",{lengthComputable:m,loaded:y,total:f});for(let w=0,_=h.length;w<_;w++){let b=h[w];b.onProgress&&b.onProgress(E)}g.enqueue(v),x()}},M=>{g.error(M)})}}});return new Response(p)}else throw new Uh(`fetch for "${l.url}" responded with ${l.status}: ${l.statusText}`,l)}).then(l=>{switch(c){case"arraybuffer":return l.arrayBuffer();case"blob":return l.blob();case"document":return l.text().then(h=>new DOMParser().parseFromString(h,a));case"json":return l.json();default:if(a==="")return l.text();{let d=/charset="?([^;"\s]*)"?/i.exec(a),u=d&&d[1]?d[1].toLowerCase():void 0,f=new TextDecoder(u);return l.arrayBuffer().then(m=>f.decode(m))}}}).then(l=>{di.add(`file:${t}`,l);let h=Ii[t];delete Ii[t];for(let d=0,u=h.length;d<u;d++){let f=h[d];f.onLoad&&f.onLoad(l)}}).catch(l=>{let h=Ii[t];if(h===void 0)throw this.manager.itemError(t),l;delete Ii[t];for(let d=0,u=h.length;d<u;d++){let f=h[d];f.onError&&f.onError(l)}this.manager.itemError(t)}).finally(()=>{this.manager.itemEnd(t)}),this.manager.itemStart(t)}setResponseType(t){return this.responseType=t,this}setMimeType(t){return this.mimeType=t,this}abort(){return this._abortController.abort(),this._abortController=new AbortController,this}},ur=new WeakMap,wc=class extends xi{constructor(t){super(t)}load(t,e,n,s){this.path!==void 0&&(t=this.path+t),t=this.manager.resolveURL(t);let r=this,o=di.get(`image:${t}`);if(o!==void 0){if(o.complete===!0)r.manager.itemStart(t),setTimeout(function(){e&&e(o),r.manager.itemEnd(t)},0);else{let d=ur.get(o);d===void 0&&(d=[],ur.set(o,d)),d.push({onLoad:e,onError:s})}return o}let a=_r("img");function c(){h(),e&&e(this);let d=ur.get(this)||[];for(let u=0;u<d.length;u++){let f=d[u];f.onLoad&&f.onLoad(this)}ur.delete(this),r.manager.itemEnd(t)}function l(d){h(),s&&s(d),di.remove(`image:${t}`);let u=ur.get(this)||[];for(let f=0;f<u.length;f++){let m=u[f];m.onError&&m.onError(d)}ur.delete(this),r.manager.itemError(t),r.manager.itemEnd(t)}function h(){a.removeEventListener("load",c,!1),a.removeEventListener("error",l,!1)}return a.addEventListener("load",c,!1),a.addEventListener("error",l,!1),t.slice(0,5)!=="data:"&&this.crossOrigin!==void 0&&(a.crossOrigin=this.crossOrigin),di.add(`image:${t}`,a),r.manager.itemStart(t),a.fetchPriority=this.priority,a.src=t,a}},No=class extends xi{constructor(t){super(t)}load(t,e,n,s){let r=new ze,o=new wc(this.manager);return o.setPriority(this.priority),o.setCache(this.cache),o.setCrossOrigin(this.crossOrigin),o.setPath(this.path),o.load(t,function(a){r.image=a,r.needsUpdate=!0,e!==void 0&&e(r)},n,s),r}},Ds=class extends Te{static registerNode(t){this.prototype._lightNode=t}constructor(t,e=1){super(),this.isLight=!0,this.type="Light",this.color=new Ft(t),this.intensity=e}copy(t,e){return super.copy(t,e),this.color.copy(t.color),this.intensity=t.intensity,this}toJSON(t){let e=super.toJSON(t);return e.object.color=this.color.getHex(),e.object.intensity=this.intensity,e}},Fo=class extends Ds{constructor(t,e,n){super(t,n),this.isHemisphereLight=!0,this.type="HemisphereLight",this.position.copy(Te.DEFAULT_UP),this.updateMatrix(),this.groundColor=new Ft(e)}copy(t,e){return super.copy(t,e),this.groundColor.copy(t.groundColor),this}toJSON(t){let e=super.toJSON(t);return e.object.groundColor=this.groundColor.getHex(),e}},Rh=new Bt,Kf=new H,Zf=new H,Pr=class{constructor(t){this.camera=t,this.intensity=1,this.bias=0,this.biasNode=null,this.normalBias=0,this.radius=1,this.blurSamples=8,this.mapSize=new Kt(512,512),this.mapType=Pn,this.map=null,this.mapPass=null,this.matrix=new Bt,this.autoUpdate=!0,this.needsUpdate=!1,this._frustum=new cs,this._frameExtents=new Kt(1,1),this._viewportCount=1,this._viewports=[new le(0,0,1,1)]}getViewportCount(){return this._viewportCount}getCamera(){return this.camera}getFrustum(){return this._frustum}updateMatrices(t){let e=this.camera;Kf.setFromMatrixPosition(t.matrixWorld),e.position.copy(Kf),Zf.setFromMatrixPosition(t.target.matrixWorld),e.lookAt(Zf),e.updateMatrixWorld(),this._updateMatrix(e,this.matrix,this._frustum)}_updateMatrix(t,e,n,s){Rh.multiplyMatrices(t.projectionMatrix,t.matrixWorldInverse),n.setFromProjectionMatrix(Rh,t.coordinateSystem,t.reversedDepth);let r=this._frameExtents,o=s?s.z/r.x:1,a=s?s.w/r.y:1,c=s?s.x/r.x:0,l=s?s.y/r.y:0;t.coordinateSystem===xr||t.reversedDepth?e.set(.5*o,0,0,.5*o+c,0,.5*a,0,.5*a+l,0,0,1,0,0,0,0,1):e.set(.5*o,0,0,.5*o+c,0,.5*a,0,.5*a+l,0,0,.5,.5,0,0,0,1),e.multiply(Rh)}getViewport(t){return this._viewports[t]}getFrameExtents(){return this._frameExtents}dispose(){this.map&&this.map.dispose(),this.mapPass&&this.mapPass.dispose()}copy(t){return this.camera=t.camera.clone(),this.intensity=t.intensity,this.bias=t.bias,this.radius=t.radius,this.autoUpdate=t.autoUpdate,this.needsUpdate=t.needsUpdate,this.normalBias=t.normalBias,this.blurSamples=t.blurSamples,this.mapSize.copy(t.mapSize),this.mapType=t.mapType,this.biasNode=t.biasNode,this}clone(){return new this.constructor().copy(this)}toJSON(){let t={};return t.intensity=this.intensity,t.bias=this.bias,t.normalBias=this.normalBias,t.radius=this.radius,t.blurSamples=this.blurSamples,t.mapSize=this.mapSize.toArray(),t.mapType=this.mapType,t.camera=this.camera.toJSON(!1).object,delete t.camera.matrix,t}},Qa=new H,tc=new Un,ui=new H,Uo=class extends Te{constructor(){super(),this.isCamera=!0,this.type="Camera",this.matrixWorldInverse=new Bt,this.projectionMatrix=new Bt,this.projectionMatrixInverse=new Bt,this.coordinateSystem=Yn,this._reversedDepth=!1}get reversedDepth(){return this._reversedDepth}copy(t,e){return super.copy(t,e),this.matrixWorldInverse.copy(t.matrixWorldInverse),this.projectionMatrix.copy(t.projectionMatrix),this.projectionMatrixInverse.copy(t.projectionMatrixInverse),this.coordinateSystem=t.coordinateSystem,this}getWorldDirection(t){return super.getWorldDirection(t).negate()}updateMatrixWorld(t){super.updateMatrixWorld(t),this.matrixWorld.decompose(Qa,tc,ui),ui.x===1&&ui.y===1&&ui.z===1?this.matrixWorldInverse.copy(this.matrixWorld).invert():this.matrixWorldInverse.compose(Qa,tc,ui.set(1,1,1)).invert()}updateWorldMatrix(t,e,n=!1){super.updateWorldMatrix(t,e,n),this.matrixWorld.decompose(Qa,tc,ui),ui.x===1&&ui.y===1&&ui.z===1?this.matrixWorldInverse.copy(this.matrixWorld).invert():this.matrixWorldInverse.compose(Qa,tc,ui.set(1,1,1)).invert()}clone(){return new this.constructor().copy(this)}},ss=new H,$f=new Kt,Jf=new Kt,Be=class extends Uo{constructor(t=50,e=1,n=.1,s=2e3){super(),this.isPerspectiveCamera=!0,this.type="PerspectiveCamera",this.fov=t,this.zoom=1,this.near=n,this.far=s,this.focus=10,this.aspect=e,this.view=null,this.filmGauge=35,this.filmOffset=0,this.updateProjectionMatrix()}copy(t,e){return super.copy(t,e),this.fov=t.fov,this.zoom=t.zoom,this.near=t.near,this.far=t.far,this.focus=t.focus,this.aspect=t.aspect,this.view=t.view===null?null:Object.assign({},t.view),this.filmGauge=t.filmGauge,this.filmOffset=t.filmOffset,this}setFocalLength(t){let e=.5*this.getFilmHeight()/t;this.fov=Cs*2*Math.atan(e),this.updateProjectionMatrix()}getFocalLength(){let t=Math.tan(uo*.5*this.fov);return .5*this.getFilmHeight()/t}getEffectiveFOV(){return Cs*2*Math.atan(Math.tan(uo*.5*this.fov)/this.zoom)}getFilmWidth(){return this.filmGauge*Math.min(this.aspect,1)}getFilmHeight(){return this.filmGauge/Math.max(this.aspect,1)}getViewBounds(t,e,n){ss.set(-1,-1,.5).applyMatrix4(this.projectionMatrixInverse),e.set(ss.x,ss.y).multiplyScalar(-t/ss.z),ss.set(1,1,.5).applyMatrix4(this.projectionMatrixInverse),n.set(ss.x,ss.y).multiplyScalar(-t/ss.z)}getViewSize(t,e){return this.getViewBounds(t,$f,Jf),e.subVectors(Jf,$f)}setViewOffset(t,e,n,s,r,o){this.aspect=t/e,this.view===null&&(this.view={enabled:!0,fullWidth:1,fullHeight:1,offsetX:0,offsetY:0,width:1,height:1}),this.view.enabled=!0,this.view.fullWidth=t,this.view.fullHeight=e,this.view.offsetX=n,this.view.offsetY=s,this.view.width=r,this.view.height=o,this.updateProjectionMatrix()}clearViewOffset(){this.view!==null&&(this.view.enabled=!1),this.updateProjectionMatrix()}updateProjectionMatrix(){let t=this.near,e=t*Math.tan(uo*.5*this.fov)/this.zoom,n=2*e,s=this.aspect*n,r=-.5*s,o=this.view;if(this.view!==null&&this.view.enabled){let c=o.fullWidth,l=o.fullHeight;r+=o.offsetX*s/c,e-=o.offsetY*n/l,s*=o.width/c,n*=o.height/l}let a=this.filmOffset;a!==0&&(r+=t*a/this.getFilmWidth()),this.projectionMatrix.makePerspective(r,r+s,e,e-n,t,this.far,this.coordinateSystem,this.reversedDepth),this.projectionMatrixInverse.copy(this.projectionMatrix).invert()}toJSON(t){let e=super.toJSON(t);return e.object.fov=this.fov,e.object.zoom=this.zoom,e.object.near=this.near,e.object.far=this.far,e.object.focus=this.focus,e.object.aspect=this.aspect,this.view!==null&&(e.object.view=Object.assign({},this.view)),e.object.filmGauge=this.filmGauge,e.object.filmOffset=this.filmOffset,e}},Oh=class extends Pr{constructor(){super(new Be(50,1,.5,500)),this.isSpotLightShadow=!0,this.focus=1,this.aspect=1}updateMatrices(t){let e=this.camera,n=Cs*2*t.angle*this.focus,s=this.mapSize.width/this.mapSize.height*this.aspect,r=t.distance||e.far;(n!==e.fov||s!==e.aspect||r!==e.far)&&(e.fov=n,e.aspect=s,e.far=r,e.updateProjectionMatrix()),super.updateMatrices(t)}copy(t){return super.copy(t),this.focus=t.focus,this.aspect=t.aspect,this}toJSON(){let t=super.toJSON();return t.focus=this.focus,t.aspect=this.aspect,t}},Oo=class extends Ds{constructor(t,e,n=0,s=Math.PI/3,r=0,o=2){super(t,e),this.isSpotLight=!0,this.type="SpotLight",this.position.copy(Te.DEFAULT_UP),this.updateMatrix(),this.target=new Te,this.distance=n,this.angle=s,this.penumbra=r,this.decay=o,this.map=null,this.shadow=new Oh}get power(){return this.intensity*Math.PI}set power(t){this.intensity=t/Math.PI}dispose(){super.dispose(),this.shadow.dispose()}copy(t,e){return super.copy(t,e),this.distance=t.distance,this.angle=t.angle,this.penumbra=t.penumbra,this.decay=t.decay,this.target=t.target.clone(),this.map=t.map,this.shadow=t.shadow.clone(),this}toJSON(t){let e=super.toJSON(t);return e.object.distance=this.distance,e.object.angle=this.angle,e.object.decay=this.decay,e.object.penumbra=this.penumbra,e.object.target=this.target.uuid,this.map&&this.map.isTexture&&(e.object.map=this.map.toJSON(t).uuid),e.object.shadow=this.shadow.toJSON(),e}},Bh=class extends Pr{constructor(){super(new Be(90,1,.5,500)),this.isPointLightShadow=!0}},Bo=class extends Ds{constructor(t,e,n=0,s=2){super(t,e),this.isPointLight=!0,this.type="PointLight",this.distance=n,this.decay=s,this.shadow=new Bh}get power(){return this.intensity*4*Math.PI}set power(t){this.intensity=t/(4*Math.PI)}dispose(){super.dispose(),this.shadow.dispose()}copy(t,e){return super.copy(t,e),this.distance=t.distance,this.decay=t.decay,this.shadow=t.shadow.clone(),this}toJSON(t){let e=super.toJSON(t);return e.object.distance=this.distance,e.object.decay=this.decay,e.object.shadow=this.shadow.toJSON(),e}},Ns=class extends Uo{constructor(t=-1,e=1,n=1,s=-1,r=.1,o=2e3){super(),this.isOrthographicCamera=!0,this.type="OrthographicCamera",this.zoom=1,this.view=null,this.left=t,this.right=e,this.top=n,this.bottom=s,this.near=r,this.far=o,this.updateProjectionMatrix()}copy(t,e){return super.copy(t,e),this.left=t.left,this.right=t.right,this.top=t.top,this.bottom=t.bottom,this.near=t.near,this.far=t.far,this.zoom=t.zoom,this.view=t.view===null?null:Object.assign({},t.view),this}setViewOffset(t,e,n,s,r,o){this.view===null&&(this.view={enabled:!0,fullWidth:1,fullHeight:1,offsetX:0,offsetY:0,width:1,height:1}),this.view.enabled=!0,this.view.fullWidth=t,this.view.fullHeight=e,this.view.offsetX=n,this.view.offsetY=s,this.view.width=r,this.view.height=o,this.updateProjectionMatrix()}clearViewOffset(){this.view!==null&&(this.view.enabled=!1),this.updateProjectionMatrix()}updateProjectionMatrix(){let t=(this.right-this.left)/(2*this.zoom),e=(this.top-this.bottom)/(2*this.zoom),n=(this.right+this.left)/2,s=(this.top+this.bottom)/2,r=n-t,o=n+t,a=s+e,c=s-e;if(this.view!==null&&this.view.enabled){let l=(this.right-this.left)/this.view.fullWidth/this.zoom,h=(this.top-this.bottom)/this.view.fullHeight/this.zoom;r+=l*this.view.offsetX,o=r+l*this.view.width,a-=h*this.view.offsetY,c=a-h*this.view.height}this.projectionMatrix.makeOrthographic(r,o,a,c,this.near,this.far,this.coordinateSystem,this.reversedDepth),this.projectionMatrixInverse.copy(this.projectionMatrix).invert()}toJSON(t){let e=super.toJSON(t);return e.object.zoom=this.zoom,e.object.left=this.left,e.object.right=this.right,e.object.top=this.top,e.object.bottom=this.bottom,e.object.near=this.near,e.object.far=this.far,this.view!==null&&(e.object.view=Object.assign({},this.view)),e}},kh=class extends Pr{constructor(){super(new Ns(-5,5,5,-5,.5,500)),this.isDirectionalLightShadow=!0}},hs=class extends Ds{constructor(t,e){super(t,e),this.isDirectionalLight=!0,this.type="DirectionalLight",this.position.copy(Te.DEFAULT_UP),this.updateMatrix(),this.target=new Te,this.shadow=new kh}dispose(){super.dispose(),this.shadow.dispose()}copy(t){return super.copy(t),this.target=t.target.clone(),this.shadow=t.shadow.clone(),this}toJSON(t){let e=super.toJSON(t);return e.object.shadow=this.shadow.toJSON(),e.object.target=this.target.uuid,e}},Hi=class{static extractUrlBase(t){let e=t.lastIndexOf("/");return e===-1?"./":t.slice(0,e+1)}static resolveURL(t,e){return typeof t!="string"||t===""?"":(/^https?:\/\//i.test(e)&&/^\//.test(t)&&(e=e.replace(/(^https?:\/\/[^\/]+).*/i,"$1")),/^(https?:)?\/\//i.test(t)||/^data:.*,.*$/i.test(t)||/^blob:.*$/i.test(t)?t:e+t)}},Ch=new WeakMap,ko=class extends xi{constructor(t){super(t),this.isImageBitmapLoader=!0,typeof createImageBitmap>"u"&&Pt("ImageBitmapLoader: createImageBitmap() not supported."),typeof fetch>"u"&&Pt("ImageBitmapLoader: fetch() not supported."),this.options={premultiplyAlpha:"none"},this._abortController=new AbortController}setOptions(t){return this.options=t,this}load(t,e,n,s){t===void 0&&(t=""),this.path!==void 0&&(t=this.path+t),t=this.manager.resolveURL(t);let r=this,o=di.get(`image-bitmap:${t}`);if(o!==void 0){if(r.manager.itemStart(t),o.then){o.then(l=>{Ch.has(o)===!0?(s&&s(Ch.get(o)),r.manager.itemError(t),r.manager.itemEnd(t)):(e&&e(l),r.manager.itemEnd(t))});return}setTimeout(function(){e&&e(o),r.manager.itemEnd(t)},0);return}let a={};a.credentials=this.withCredentials||this.crossOrigin!=="anonymous"?"include":"same-origin",a.headers=this.requestHeader,a.priority=this.priority,a.cache=this.cache,a.signal=typeof AbortSignal.any=="function"?AbortSignal.any([this._abortController.signal,this.manager.abortController.signal]):this._abortController.signal;let c=fetch(t,a).then(function(l){return l.blob()}).then(function(l){return createImageBitmap(l,Object.assign({},r.options,{colorSpaceConversion:"none"}))}).then(function(l){return di.add(`image-bitmap:${t}`,l),e&&e(l),r.manager.itemEnd(t),l}).catch(function(l){s&&s(l),Ch.set(c,l),di.remove(`image-bitmap:${t}`),r.manager.itemError(t),r.manager.itemEnd(t)});di.add(`image-bitmap:${t}`,c),r.manager.itemStart(t)}abort(){return this._abortController.abort(),this._abortController=new AbortController,this}},dr=-90,fr=1,Ir=class extends Te{constructor(t,e,n){super(),this.type="CubeCamera",this.renderTarget=n,this.coordinateSystem=null,this.activeMipmapLevel=0;let s=new Be(dr,fr,t,e);s.layers=this.layers,this.add(s);let r=new Be(dr,fr,t,e);r.layers=this.layers,this.add(r);let o=new Be(dr,fr,t,e);o.layers=this.layers,this.add(o);let a=new Be(dr,fr,t,e);a.layers=this.layers,this.add(a);let c=new Be(dr,fr,t,e);c.layers=this.layers,this.add(c);let l=new Be(dr,fr,t,e);l.layers=this.layers,this.add(l)}updateCoordinateSystem(){let t=this.coordinateSystem,e=this.children.concat(),[n,s,r,o,a,c]=e;for(let l of e)this.remove(l);if(t===Yn)n.up.set(0,1,0),n.lookAt(1,0,0),s.up.set(0,1,0),s.lookAt(-1,0,0),r.up.set(0,0,-1),r.lookAt(0,1,0),o.up.set(0,0,1),o.lookAt(0,-1,0),a.up.set(0,1,0),a.lookAt(0,0,1),c.up.set(0,1,0),c.lookAt(0,0,-1);else if(t===xr)n.up.set(0,-1,0),n.lookAt(-1,0,0),s.up.set(0,-1,0),s.lookAt(1,0,0),r.up.set(0,0,1),r.lookAt(0,1,0),o.up.set(0,0,-1),o.lookAt(0,-1,0),a.up.set(0,-1,0),a.lookAt(0,0,1),c.up.set(0,-1,0),c.lookAt(0,0,-1);else throw new Error("THREE.CubeCamera.updateCoordinateSystem(): Invalid coordinate system: "+t);for(let l of e)this.add(l),l.updateMatrixWorld()}update(t,e){this.parent===null&&this.updateMatrixWorld();let{renderTarget:n,activeMipmapLevel:s}=this;this.coordinateSystem!==t.coordinateSystem&&(this.coordinateSystem=t.coordinateSystem,this.updateCoordinateSystem());let[r,o,a,c,l,h]=this.children,d=t.getRenderTarget(),u=t.getActiveCubeFace(),f=t.getActiveMipmapLevel(),m=t.xr.enabled;t.xr.enabled=!1;let y=n.texture.mipmapsAutoUpdate;n.texture.mipmapsAutoUpdate=!1;let p=!1;t.isWebGLRenderer===!0?p=t.state.buffers.depth.getReversed():p=t.reversedDepthBuffer,t.setRenderTarget(n,0,s),p&&t.autoClear===!1&&t.clearDepth(),t.render(e,r),t.setRenderTarget(n,1,s),p&&t.autoClear===!1&&t.clearDepth(),t.render(e,o),t.setRenderTarget(n,2,s),p&&t.autoClear===!1&&t.clearDepth(),t.render(e,a),t.setRenderTarget(n,3,s),p&&t.autoClear===!1&&t.clearDepth(),t.render(e,c),t.setRenderTarget(n,4,s),p&&t.autoClear===!1&&t.clearDepth(),t.render(e,l),n.texture.mipmapsAutoUpdate=y,t.setRenderTarget(n,5,s),p&&t.autoClear===!1&&t.clearDepth(),t.render(e,h),t.setRenderTarget(d,u,f),t.xr.enabled=m,n.texture.needsPMREMUpdate=!0}},Ec=class extends Be{constructor(t=[]){super(),this.isArrayCamera=!0,this.isMultiViewCamera=!1,this.cameras=t,this.perCameraFrustumCulled=!1}},yu="\\[\\]\\.:\\/",Jg=new RegExp("["+yu+"]","g"),vu="[^"+yu+"]",jg="[^"+yu.replace("\\.","")+"]",Qg=/((?:WC+[\/:])*)/.source.replace("WC",vu),tx=/(WCOD+)?/.source.replace("WCOD",jg),ex=/(?:\.(WC+)(?:\[(.+)\])?)?/.source.replace("WC",vu),nx=/\.(WC+)(?:\[(.+)\])?/.source.replace("WC",vu),ix=new RegExp("^"+Qg+tx+ex+nx+"$"),sx=["material","materials","bones","map"],zh=class{constructor(t,e,n){let s=n||_e.parseTrackName(e);this._targetGroup=t,this._bindings=t.subscribe_(e,s)}getValue(t,e){this.bind();let n=this._targetGroup.nCachedObjects_,s=this._bindings[n];s!==void 0&&s.getValue(t,e)}setValue(t,e){let n=this._bindings;for(let s=this._targetGroup.nCachedObjects_,r=n.length;s!==r;++s)n[s].setValue(t,e)}bind(){let t=this._bindings;for(let e=this._targetGroup.nCachedObjects_,n=t.length;e!==n;++e)t[e].bind()}unbind(){let t=this._bindings;for(let e=this._targetGroup.nCachedObjects_,n=t.length;e!==n;++e)t[e].unbind()}},_e=class i{constructor(t,e,n){this.path=e,this.parsedPath=n||i.parseTrackName(e),this.node=i.findNode(t,this.parsedPath.nodeName),this.rootNode=t,this.getValue=this._getValue_unbound,this.setValue=this._setValue_unbound}static create(t,e,n){return t&&t.isAnimationObjectGroup?new i.Composite(t,e,n):new i(t,e,n)}static sanitizeNodeName(t){return t.replace(/\s/g,"_").replace(Jg,"")}static parseTrackName(t){let e=ix.exec(t);if(e===null)throw new Error("THREE.PropertyBinding: Cannot parse trackName: "+t);let n={nodeName:e[2],objectName:e[3],objectIndex:e[4],propertyName:e[5],propertyIndex:e[6]},s=n.nodeName&&n.nodeName.lastIndexOf(".");if(s!==void 0&&s!==-1){let r=n.nodeName.substring(s+1);sx.indexOf(r)!==-1&&(n.nodeName=n.nodeName.substring(0,s),n.objectName=r)}if(n.propertyName===null||n.propertyName.length===0)throw new Error("THREE.PropertyBinding: can not parse propertyName from trackName: "+t);return n}static findNode(t,e){if(e===void 0||e===""||e==="."||e===-1||e===t.name||e===t.uuid)return t;if(t.skeleton){let n=t.skeleton.getBoneByName(e);if(n!==void 0)return n}if(t.children){let n=function(r){for(let o=0;o<r.length;o++){let a=r[o];if(a.name===e||a.uuid===e)return a;let c=n(a.children);if(c)return c}return null},s=n(t.children);if(s)return s}return null}_getValue_unavailable(){}_setValue_unavailable(){}_getValue_direct(t,e){t[e]=this.targetObject[this.propertyName]}_getValue_array(t,e){let n=this.resolvedProperty;for(let s=0,r=n.length;s!==r;++s)t[e++]=n[s]}_getValue_arrayElement(t,e){t[e]=this.resolvedProperty[this.propertyIndex]}_getValue_toArray(t,e){this.resolvedProperty.toArray(t,e)}_setValue_direct(t,e){this.targetObject[this.propertyName]=t[e]}_setValue_direct_setNeedsUpdate(t,e){this.targetObject[this.propertyName]=t[e],this.targetObject.needsUpdate=!0}_setValue_direct_setMatrixWorldNeedsUpdate(t,e){this.targetObject[this.propertyName]=t[e],this.targetObject.matrixWorldNeedsUpdate=!0}_setValue_array(t,e){let n=this.resolvedProperty;for(let s=0,r=n.length;s!==r;++s)n[s]=t[e++]}_setValue_array_setNeedsUpdate(t,e){let n=this.resolvedProperty;for(let s=0,r=n.length;s!==r;++s)n[s]=t[e++];this.targetObject.needsUpdate=!0}_setValue_array_setMatrixWorldNeedsUpdate(t,e){let n=this.resolvedProperty;for(let s=0,r=n.length;s!==r;++s)n[s]=t[e++];this.targetObject.matrixWorldNeedsUpdate=!0}_setValue_arrayElement(t,e){this.resolvedProperty[this.propertyIndex]=t[e]}_setValue_arrayElement_setNeedsUpdate(t,e){this.resolvedProperty[this.propertyIndex]=t[e],this.targetObject.needsUpdate=!0}_setValue_arrayElement_setMatrixWorldNeedsUpdate(t,e){this.resolvedProperty[this.propertyIndex]=t[e],this.targetObject.matrixWorldNeedsUpdate=!0}_setValue_fromArray(t,e){this.resolvedProperty.fromArray(t,e)}_setValue_fromArray_setNeedsUpdate(t,e){this.resolvedProperty.fromArray(t,e),this.targetObject.needsUpdate=!0}_setValue_fromArray_setMatrixWorldNeedsUpdate(t,e){this.resolvedProperty.fromArray(t,e),this.targetObject.matrixWorldNeedsUpdate=!0}_getValue_unbound(t,e){this.bind(),this.getValue(t,e)}_setValue_unbound(t,e){this.bind(),this.setValue(t,e)}bind(){let t=this.node,e=this.parsedPath,n=e.objectName,s=e.propertyName,r=e.propertyIndex;if(t||(t=i.findNode(this.rootNode,e.nodeName),this.node=t),this.getValue=this._getValue_unavailable,this.setValue=this._setValue_unavailable,!t){Pt("PropertyBinding: No target node found for track: "+this.path+".");return}if(n){let l=e.objectIndex;switch(n){case"materials":if(!t.material){Ot("PropertyBinding: Can not bind to material as node does not have a material.",this);return}if(!t.material.materials){Ot("PropertyBinding: Can not bind to material.materials as node.material does not have a materials array.",this);return}t=t.material.materials;break;case"bones":if(!t.skeleton){Ot("PropertyBinding: Can not bind to bones as node does not have a skeleton.",this);return}t=t.skeleton.bones;for(let h=0;h<t.length;h++)if(t[h].name===l){l=h;break}break;case"map":if("map"in t){t=t.map;break}if(!t.material){Ot("PropertyBinding: Can not bind to material as node does not have a material.",this);return}if(!t.material.map){Ot("PropertyBinding: Can not bind to material.map as node.material does not have a map.",this);return}t=t.material.map;break;default:if(t[n]===void 0){Ot("PropertyBinding: Can not bind to objectName of node undefined.",this);return}t=t[n]}if(l!==void 0){if(t[l]===void 0){Ot("PropertyBinding: Trying to bind to objectIndex of objectName, but is undefined.",this,t);return}t=t[l]}}let o=t[s];if(o===void 0){let l=e.nodeName;Ot("PropertyBinding: Trying to update property for track: "+l+"."+s+" but it wasn't found.",t);return}let a=this.Versioning.None;this.targetObject=t,t.isMaterial===!0?a=this.Versioning.NeedsUpdate:t.isObject3D===!0&&(a=this.Versioning.MatrixWorldNeedsUpdate);let c=this.BindingType.Direct;if(r!==void 0){if(s==="morphTargetInfluences"){if(!t.geometry){Ot("PropertyBinding: Can not bind to morphTargetInfluences because node does not have a geometry.",this);return}if(!t.geometry.morphAttributes){Ot("PropertyBinding: Can not bind to morphTargetInfluences because node does not have a geometry.morphAttributes.",this);return}t.morphTargetDictionary[r]!==void 0&&(r=t.morphTargetDictionary[r])}c=this.BindingType.ArrayElement,this.resolvedProperty=o,this.propertyIndex=r}else o.fromArray!==void 0&&o.toArray!==void 0?(c=this.BindingType.HasFromToArray,this.resolvedProperty=o):Array.isArray(o)?(c=this.BindingType.EntireArray,this.resolvedProperty=o):this.propertyName=s;this.getValue=this.GetterByBindingType[c],this.setValue=this.SetterByBindingTypeAndVersioning[c][a]}unbind(){this.node=null,this.getValue=this._getValue_unbound,this.setValue=this._setValue_unbound}};_e.Composite=zh;_e.prototype.BindingType={Direct:0,EntireArray:1,ArrayElement:2,HasFromToArray:3};_e.prototype.Versioning={None:0,NeedsUpdate:1,MatrixWorldNeedsUpdate:2};_e.prototype.GetterByBindingType=[_e.prototype._getValue_direct,_e.prototype._getValue_array,_e.prototype._getValue_arrayElement,_e.prototype._getValue_toArray];_e.prototype.SetterByBindingTypeAndVersioning=[[_e.prototype._setValue_direct,_e.prototype._setValue_direct_setNeedsUpdate,_e.prototype._setValue_direct_setMatrixWorldNeedsUpdate],[_e.prototype._setValue_array,_e.prototype._setValue_array_setNeedsUpdate,_e.prototype._setValue_array_setMatrixWorldNeedsUpdate],[_e.prototype._setValue_arrayElement,_e.prototype._setValue_arrayElement_setNeedsUpdate,_e.prototype._setValue_arrayElement_setMatrixWorldNeedsUpdate],[_e.prototype._setValue_fromArray,_e.prototype._setValue_fromArray_setNeedsUpdate,_e.prototype._setValue_fromArray_setMatrixWorldNeedsUpdate]];ES=new Float32Array(1),Eu=class Eu{constructor(t,e,n,s){this.elements=[1,0,0,1],t!==void 0&&this.set(t,e,n,s)}identity(){return this.set(1,0,0,1),this}fromArray(t,e=0){for(let n=0;n<4;n++)this.elements[n]=t[n+e];return this}set(t,e,n,s){let r=this.elements;return r[0]=t,r[2]=e,r[1]=n,r[3]=s,this}};Eu.prototype.isMatrix2=!0;Hh=Eu;typeof __THREE_DEVTOOLS__<"u"&&__THREE_DEVTOOLS__.dispatchEvent(new CustomEvent("register",{detail:{revision:"187"}}));typeof window<"u"&&(window.__THREE__?Pt("WARNING: Multiple instances of Three.js being imported."):window.__THREE__="187")});function om(){let i=null,t=!1,e=null,n=null;function s(r,o){n=i.requestAnimationFrame(s),e(r,o)}return{start:function(){t!==!0&&e!==null&&i!==null&&(n=i.requestAnimationFrame(s),t=!0)},stop:function(){i!==null&&i.cancelAnimationFrame(n),t=!1},setAnimationLoop:function(r){e=r},setContext:function(r){i=r}}}function ax(i){let t=new WeakMap;function e(a,c){let l=a.array,h=a.usage,d=l.byteLength,u=i.createBuffer();i.bindBuffer(c,u),i.bufferData(c,l,h),a.onUploadCallback();let f;if(l instanceof Float32Array)f=i.FLOAT;else if(typeof Float16Array<"u"&&l instanceof Float16Array)f=i.HALF_FLOAT;else if(l instanceof Uint16Array)a.isFloat16BufferAttribute?f=i.HALF_FLOAT:f=i.UNSIGNED_SHORT;else if(l instanceof Int16Array)f=i.SHORT;else if(l instanceof Uint32Array)f=i.UNSIGNED_INT;else if(l instanceof Int32Array)f=i.INT;else if(l instanceof Int8Array)f=i.BYTE;else if(l instanceof Uint8Array)f=i.UNSIGNED_BYTE;else if(l instanceof Uint8ClampedArray)f=i.UNSIGNED_BYTE;else throw new Error("THREE.WebGLAttributes: Unsupported buffer data format: "+l);return{buffer:u,type:f,bytesPerElement:l.BYTES_PER_ELEMENT,version:a.version,size:d}}function n(a,c,l){let h=c.array,d=c.updateRanges;if(i.bindBuffer(l,a),d.length===0)i.bufferSubData(l,0,h);else{d.sort((f,m)=>f.start-m.start);let u=0;for(let f=1;f<d.length;f++){let m=d[u],y=d[f];y.start<=m.start+m.count+1?m.count=Math.max(m.count,y.start+y.count-m.start):(++u,d[u]=y)}d.length=u+1;for(let f=0,m=d.length;f<m;f++){let y=d[f];i.bufferSubData(l,y.start*h.BYTES_PER_ELEMENT,h,y.start,y.count)}c.clearUpdateRanges()}c.onUploadCallback()}function s(a){return a.isInterleavedBufferAttribute&&(a=a.data),t.get(a)}function r(a){a.isInterleavedBufferAttribute&&(a=a.data);let c=t.get(a);c&&(i.deleteBuffer(c.buffer),t.delete(a))}function o(a,c){if(a.isInterleavedBufferAttribute&&(a=a.data),a.isGLBufferAttribute){let h=t.get(a);(!h||h.version<a.version)&&t.set(a,{buffer:a.buffer,type:a.type,bytesPerElement:a.elementSize,version:a.version});return}let l=t.get(a);if(l===void 0)t.set(a,e(a,c));else if(l.version<a.version){if(l.size!==a.array.byteLength)throw new Error("THREE.WebGLAttributes: The size of the buffer attribute's array buffer does not match the original size. Resizing buffer attributes is not supported.");n(l.buffer,a,c),l.version=a.version}}return{get:s,remove:r,update:o}}function Gy(i,t,e,n,s,r){let o=new Ft(0),a=s===!0?0:1,c,l,h=null,d=0,u=null;function f(x){let M=x.isScene===!0?x.background:null;if(M&&M.isTexture){let v=x.backgroundBlurriness>0;M=t.get(M,v)}return M}function m(x){let M=!1,v=f(x);v===null?p(o,a):v&&v.isColor&&(p(v,1),M=!0);let E=i.xr.getEnvironmentBlendMode();E==="additive"?e.buffers.color.setClear(0,0,0,1,r):E==="alpha-blend"&&e.buffers.color.setClear(0,0,0,0,r),(i.autoClear||M)&&(e.buffers.depth.setTest(!0),e.buffers.depth.setMask(!0),e.buffers.color.setMask(!0),i.clear(i.autoClearColor,i.autoClearDepth,i.autoClearStencil))}function y(x,M){let v=f(M);v&&v.isCubeTexture?(l===void 0&&(l=new _n(new Rr(1,1,1),new mi({name:"BackgroundCubeMaterial",uniforms:zs(Mi.backgroundCube.uniforms),vertexShader:Mi.backgroundCube.vertexShader,fragmentShader:Mi.backgroundCube.fragmentShader,side:vn,depthTest:!1,depthWrite:!1,fog:!1,allowOverride:!1})),l.geometry.deleteAttribute("normal"),l.geometry.deleteAttribute("uv"),l.onBeforeRender=function(E,w,_){this.matrixWorld.copyPosition(_.matrixWorld)},Object.defineProperty(l.material,"envMap",{get:function(){return this.uniforms.envMap.value}}),n.update(l)),l.material.uniforms.envMap.value=v,l.material.uniforms.backgroundBlurriness.value=M.backgroundBlurriness,l.material.uniforms.backgroundIntensity.value=M.backgroundIntensity,l.material.uniforms.backgroundRotation.value.setFromMatrix4(Hy.makeRotationFromEuler(M.backgroundRotation)).transpose(),v.isRenderTargetTexture===!1&&l.material.uniforms.backgroundRotation.value.premultiply(am),l.material.toneMapped=Yt.getTransfer(v.colorSpace)!==oe,(h!==v||d!==v.version||u!==i.toneMapping)&&(l.material.needsUpdate=!0,h=v,d=v.version,u=i.toneMapping),l.layers.enableAll(),x.unshift(l,l.geometry,l.material,0,0,null)):v&&v.isTexture&&(c===void 0&&(c=new _n(new Io(2,2),new mi({name:"BackgroundMaterial",uniforms:zs(Mi.background.uniforms),vertexShader:Mi.background.vertexShader,fragmentShader:Mi.background.fragmentShader,side:Kn,depthTest:!1,depthWrite:!1,fog:!1,allowOverride:!1})),c.geometry.deleteAttribute("normal"),Object.defineProperty(c.material,"map",{get:function(){return this.uniforms.t2D.value}}),n.update(c)),c.material.uniforms.t2D.value=v,c.material.uniforms.backgroundIntensity.value=M.backgroundIntensity,c.material.toneMapped=Yt.getTransfer(v.colorSpace)!==oe,v.matrixAutoUpdate===!0&&v.updateMatrix(),c.material.uniforms.uvTransform.value.copy(v.matrix),(h!==v||d!==v.version||u!==i.toneMapping)&&(c.material.needsUpdate=!0,h=v,d=v.version,u=i.toneMapping),c.layers.enableAll(),x.unshift(c,c.geometry,c.material,0,0,null))}function p(x,M){x.getRGB(gl,_u(i)),e.buffers.color.setClear(gl.r,gl.g,gl.b,M,r)}function g(){l!==void 0&&(l.geometry.dispose(),l.material.dispose(),l=void 0),c!==void 0&&(c.geometry.dispose(),c.material.dispose(),c=void 0)}return{getClearColor:function(){return o},setClearColor:function(x,M=1){o.set(x),a=M,p(o,a)},getClearAlpha:function(){return a},setClearAlpha:function(x){a=x,p(o,a)},render:m,addToRenderList:y,dispose:g}}function Vy(i,t){let e=i.getParameter(i.MAX_VERTEX_ATTRIBS),n={},s=u(null),r=s,o=!1;function a(L,D,I,A,U){let O=!1,B=d(L,A,I,D);r!==B&&(r=B,l(r.object)),O=f(L,A,I,U),O&&m(L,A,I,U),U!==null&&t.update(U,i.ELEMENT_ARRAY_BUFFER),(O||o)&&(o=!1,v(L,D,I,A),U!==null&&i.bindBuffer(i.ELEMENT_ARRAY_BUFFER,t.get(U).buffer))}function c(){return i.createVertexArray()}function l(L){return i.bindVertexArray(L)}function h(L){return i.deleteVertexArray(L)}function d(L,D,I,A){let U=A.wireframe===!0,O=n[D.id];O===void 0&&(O={},n[D.id]=O);let B=L.isInstancedMesh===!0?L.id:0,$=O[B];$===void 0&&($={},O[B]=$);let z=$[I.id];z===void 0&&(z={},$[I.id]=z);let V=z[U];return V===void 0&&(V=u(c()),z[U]=V),V}function u(L){let D=[],I=[],A=[];for(let U=0;U<e;U++)D[U]=0,I[U]=0,A[U]=0;return{geometry:null,program:null,wireframe:!1,newAttributes:D,enabledAttributes:I,attributeDivisors:A,object:L,attributes:{},index:null}}function f(L,D,I,A){let U=r.attributes,O=D.attributes,B=0,$=I.getAttributes();for(let z in $)if($[z].location>=0){let Z=U[z],ct=O[z];if(ct===void 0&&(z==="instanceMatrix"&&L.instanceMatrix&&(ct=L.instanceMatrix),z==="instanceColor"&&L.instanceColor&&(ct=L.instanceColor)),Z===void 0||Z.attribute!==ct||ct&&Z.data!==ct.data)return!0;B++}return r.attributesNum!==B||r.index!==A}function m(L,D,I,A){let U={},O=D.attributes,B=0,$=I.getAttributes();for(let z in $)if($[z].location>=0){let Z=O[z];Z===void 0&&(z==="instanceMatrix"&&L.instanceMatrix&&(Z=L.instanceMatrix),z==="instanceColor"&&L.instanceColor&&(Z=L.instanceColor));let ct={};ct.attribute=Z,Z&&Z.data&&(ct.data=Z.data),U[z]=ct,B++}r.attributes=U,r.attributesNum=B,r.index=A}function y(){let L=r.newAttributes;for(let D=0,I=L.length;D<I;D++)L[D]=0}function p(L){g(L,0)}function g(L,D){let I=r.newAttributes,A=r.enabledAttributes,U=r.attributeDivisors;I[L]=1,A[L]===0&&(i.enableVertexAttribArray(L),A[L]=1),U[L]!==D&&(i.vertexAttribDivisor(L,D),U[L]=D)}function x(){let L=r.newAttributes,D=r.enabledAttributes;for(let I=0,A=D.length;I<A;I++)D[I]!==L[I]&&(i.disableVertexAttribArray(I),D[I]=0)}function M(L,D,I,A,U,O,B){B===!0?i.vertexAttribIPointer(L,D,I,U,O):i.vertexAttribPointer(L,D,I,A,U,O)}function v(L,D,I,A){y();let U=A.attributes,O=I.getAttributes(),B=D.defaultAttributeValues;for(let $ in O){let z=O[$];if(z.location>=0){let V=U[$];if(V===void 0&&($==="instanceMatrix"&&L.instanceMatrix&&(V=L.instanceMatrix),$==="instanceColor"&&L.instanceColor&&(V=L.instanceColor)),V!==void 0){let Z=V.normalized,ct=V.itemSize,Tt=t.get(V);if(Tt===void 0)continue;let Y=Tt.buffer,Q=Tt.type,it=Tt.bytesPerElement,gt=Q===i.INT||Q===i.UNSIGNED_INT||V.gpuType===Pc;if(V.isInterleavedBufferAttribute){let ot=V.data,Lt=ot.isInterleavedBuffer===!0?ot.stride:ot.itemSize,re=V.offset;if(ot.isInstancedInterleavedBuffer||ot.isInstancedBufferAttribute){for(let bt=0;bt<z.locationSize;bt++)g(z.location+bt,ot.meshPerAttribute);L.isInstancedMesh!==!0&&A._maxInstanceCount===void 0&&(A._maxInstanceCount=ot.meshPerAttribute*ot.count)}else for(let bt=0;bt<z.locationSize;bt++)p(z.location+bt);i.bindBuffer(i.ARRAY_BUFFER,Y);for(let bt=0;bt<z.locationSize;bt++)M(z.location+bt,ct/z.locationSize,Q,Z,Lt*it,(re+ct/z.locationSize*bt)*it,gt)}else{if(V.isInstancedBufferAttribute){for(let ot=0;ot<z.locationSize;ot++)g(z.location+ot,V.meshPerAttribute);L.isInstancedMesh!==!0&&A._maxInstanceCount===void 0&&(A._maxInstanceCount=V.meshPerAttribute*V.count)}else for(let ot=0;ot<z.locationSize;ot++)p(z.location+ot);i.bindBuffer(i.ARRAY_BUFFER,Y);for(let ot=0;ot<z.locationSize;ot++)M(z.location+ot,ct/z.locationSize,Q,Z,ct*it,ct/z.locationSize*ot*it,gt)}}else if(B!==void 0){let Z=B[$];if(Z!==void 0)switch(Z.length){case 2:i.vertexAttrib2fv(z.location,Z);break;case 3:i.vertexAttrib3fv(z.location,Z);break;case 4:i.vertexAttrib4fv(z.location,Z);break;default:i.vertexAttrib1fv(z.location,Z)}}}}x()}function E(){P();for(let L in n){let D=n[L];for(let I in D){let A=D[I];for(let U in A){let O=A[U];for(let B in O)h(O[B].object),delete O[B];delete A[U]}}delete n[L]}}function w(L){if(n[L.id]===void 0)return;let D=n[L.id];for(let I in D){let A=D[I];for(let U in A){let O=A[U];for(let B in O)h(O[B].object),delete O[B];delete A[U]}}delete n[L.id]}function _(L){for(let D in n){let I=n[D];for(let A in I){let U=I[A];if(U[L.id]===void 0)continue;let O=U[L.id];for(let B in O)h(O[B].object),delete O[B];delete U[L.id]}}}function b(L){for(let D in n){let I=n[D],A=L.isInstancedMesh===!0?L.id:0,U=I[A];if(U!==void 0){for(let O in U){let B=U[O];for(let $ in B)h(B[$].object),delete B[$];delete U[O]}delete I[A],Object.keys(I).length===0&&delete n[D]}}}function P(){C(),o=!0,r!==s&&(r=s,l(r.object))}function C(){s.geometry=null,s.program=null,s.wireframe=!1}return{setup:a,reset:P,resetDefaultState:C,dispose:E,releaseStatesOfGeometry:w,releaseStatesOfObject:b,releaseStatesOfProgram:_,initAttributes:y,enableAttribute:p,disableUnusedAttributes:x}}function Wy(i,t,e){let n;function s(c){n=c}function r(c,l){i.drawArrays(n,c,l),e.update(l,n,1)}function o(c,l,h){h!==0&&(i.drawArraysInstanced(n,c,l,h),e.update(l,n,h))}function a(c,l,h){if(h===0)return;t.get("WEBGL_multi_draw").multiDrawArraysWEBGL(n,c,0,l,0,h);let u=0;for(let f=0;f<h;f++)u+=l[f];e.update(u,n,1)}this.setMode=s,this.render=r,this.renderInstances=o,this.renderMultiDraw=a}function Xy(i,t,e,n){let s;function r(){if(s!==void 0)return s;if(t.has("EXT_texture_filter_anisotropic")===!0){let _=t.get("EXT_texture_filter_anisotropic");s=i.getParameter(_.MAX_TEXTURE_MAX_ANISOTROPY_EXT)}else s=0;return s}function o(_){return!(_!==Jn&&n.convert(_)!==i.getParameter(i.IMPLEMENTATION_COLOR_READ_FORMAT))}function a(_){let b=_===ci&&(t.has("EXT_color_buffer_half_float")||t.has("EXT_color_buffer_float"));return!(_!==Pn&&_!==Bn&&!b&&n.convert(_)!==i.getParameter(i.IMPLEMENTATION_COLOR_READ_TYPE))}function c(_){if(_==="highp"){if(i.getShaderPrecisionFormat(i.VERTEX_SHADER,i.HIGH_FLOAT).precision>0&&i.getShaderPrecisionFormat(i.FRAGMENT_SHADER,i.HIGH_FLOAT).precision>0)return"highp";_="mediump"}return _==="mediump"&&i.getShaderPrecisionFormat(i.VERTEX_SHADER,i.MEDIUM_FLOAT).precision>0&&i.getShaderPrecisionFormat(i.FRAGMENT_SHADER,i.MEDIUM_FLOAT).precision>0?"mediump":"lowp"}let l=e.precision!==void 0?e.precision:"highp",h=c(l);h!==l&&(Pt("WebGLRenderer:",l,"not supported, using",h,"instead."),l=h);let d=e.reversedDepthBuffer===!0&&t.has("EXT_clip_control"),u=e.logarithmicDepthBuffer===!0&&d===!1;e.reversedDepthBuffer===!0&&d===!1&&Pt("WebGLRenderer: Unable to use reversed depth buffer due to missing EXT_clip_control extension. Fallback to default depth buffer."),e.logarithmicDepthBuffer===!0&&d===!0&&Pt("WebGLRenderer: Logarithmic depth buffer is ignored when reversed depth buffer is enabled.");let f=i.getParameter(i.MAX_TEXTURE_IMAGE_UNITS),m=i.getParameter(i.MAX_VERTEX_TEXTURE_IMAGE_UNITS),y=i.getParameter(i.MAX_TEXTURE_SIZE),p=i.getParameter(i.MAX_CUBE_MAP_TEXTURE_SIZE),g=i.getParameter(i.MAX_VERTEX_ATTRIBS),x=i.getParameter(i.MAX_VERTEX_UNIFORM_VECTORS),M=i.getParameter(i.MAX_VARYING_VECTORS),v=i.getParameter(i.MAX_FRAGMENT_UNIFORM_VECTORS),E=i.getParameter(i.MAX_SAMPLES),w=i.getParameter(i.SAMPLES);return{isWebGL2:!0,getMaxAnisotropy:r,getMaxPrecision:c,textureFormatReadable:o,textureTypeReadable:a,precision:l,logarithmicDepthBuffer:u,reversedDepthBuffer:d,maxTextures:f,maxVertexTextures:m,maxTextureSize:y,maxCubemapSize:p,maxAttributes:g,maxVertexUniforms:x,maxVaryings:M,maxFragmentUniforms:v,maxSamples:E,samples:w}}function qy(i){let t=this,e=null,n=0,s=!1,r=!1,o=new oi,a=new kt,c={value:null,needsUpdate:!1};this.uniform=c,this.numPlanes=0,this.numIntersection=0,this.init=function(d,u){let f=d.length!==0||u||n!==0||s;return s=u,n=d.length,f},this.beginShadows=function(){r=!0,h(null)},this.endShadows=function(){r=!1},this.setGlobalState=function(d,u){e=h(d,u,0)},this.setState=function(d,u,f){let m=d.clippingPlanes,y=d.clipIntersection,p=d.clipShadows,g=i.get(d);if(!s||m===null||m.length===0||r&&!p)r?h(null):l();else{let x=r?0:n,M=x*4,v=g.clippingState||null;c.value=v,v=h(m,u,M,f);for(let E=0;E!==M;++E)v[E]=e[E];g.clippingState=v,this.numIntersection=y?this.numPlanes:0,this.numPlanes+=x}};function l(){c.value!==e&&(c.value=e,c.needsUpdate=n>0),t.numPlanes=n,t.numIntersection=0}function h(d,u,f,m){let y=d!==null?d.length:0,p=null;if(y!==0){if(p=c.value,m!==!0||p===null){let g=f+y*4,x=u.matrixWorldInverse;a.getNormalMatrix(x),(p===null||p.length<g)&&(p=new Float32Array(g));for(let M=0,v=f;M!==y;++M,v+=4)o.copy(d[M]).applyMatrix4(x,a),o.normal.toArray(p,v),p[v+3]=o.constant}c.value=p,c.needsUpdate=!0}return t.numPlanes=y,t.numIntersection=0,p}}function zp(i,t,e){return new Jo(i,{minFilter:$n,generateMipmaps:t,type:ci,colorSpace:gn,depthBuffer:e})}function jo(i,t,e){return new mi({name:i,uniforms:t,vertexShader:qt.cube_vert,fragmentShader:e,side:vn,blending:Fs,depthTest:!1,depthWrite:!1})}function jy(){return jo("PMREMGGXConvolution",{envMap:{value:null},roughness:{value:0},lodBias:{value:0}},`

		#define GGX_SAMPLES ${cm}u

		varying vec3 vWorldDirection;

		uniform samplerCube envMap;
		uniform float roughness;
		uniform float lodBias;

		#include <common>

		// Van der Corput radical inverse
		float radicalInverse_VdC( uint bits ) {

			bits = ( bits << 16u ) | ( bits >> 16u );
			bits = ( ( bits & 0x55555555u ) << 1u ) | ( ( bits & 0xAAAAAAAAu ) >> 1u );
			bits = ( ( bits & 0x33333333u ) << 2u ) | ( ( bits & 0xCCCCCCCCu ) >> 2u );
			bits = ( ( bits & 0x0F0F0F0Fu ) << 4u ) | ( ( bits & 0xF0F0F0F0u ) >> 4u );
			bits = ( ( bits & 0x00FF00FFu ) << 8u ) | ( ( bits & 0xFF00FF00u ) >> 8u );
			return float( bits ) * 2.3283064365386963e-10; // / 0x100000000

		}

		// Hammersley sequence
		vec2 hammersley( uint i, uint N ) {

			return vec2( float( i ) / float( N ), radicalInverse_VdC( i ) );

		}

		void main() {

			vec3 N = normalize( vWorldDirection );

			// For very low roughness, just sample the environment directly
			if ( roughness < 0.001 ) {

				gl_FragColor = vec4( textureLod( envMap, N, 0.0 ).rgb, 1.0 );
				return;

			}

			float alpha = roughness * roughness;
			float alpha2 = alpha * alpha;

			// Tangent space basis for VNDF sampling
			vec3 up = abs( N.z ) < 0.999 ? vec3( 0.0, 0.0, 1.0 ) : vec3( 1.0, 0.0, 0.0 );
			vec3 tangent = normalize( cross( up, N ) );
			vec3 bitangent = cross( N, tangent );

			vec3 prefilteredColor = vec3( 0.0 );
			float totalWeight = 0.0;

			for ( uint i = 0u; i < GGX_SAMPLES; i ++ ) {

				vec2 Xi = hammersley( i, GGX_SAMPLES );

				// With V = N, sample the reflected direction directly.
				float invQ = 1.0 / ( 1.0 - Xi.x + alpha2 * Xi.x );
				float NdotL = ( 1.0 - Xi.x - alpha2 * Xi.x ) * invQ;

				if ( NdotL > 0.0 ) {

					float phi = 2.0 * PI * Xi.y;
					float sinTheta = 2.0 * alpha * sqrt( Xi.x * ( 1.0 - Xi.x ) ) * invQ;
					vec3 L = N * NdotL + ( tangent * cos( phi ) + bitangent * sin( phi ) ) * sinTheta;

					// Match the source mip to the sample's solid angle. The terms
					// independent of the sample are precomputed in lodBias.
					float d = alpha2 * invQ;
					float lod = max( log2( d ) + lodBias, 0.0 );

					// Weight by NdotL for the split-sum approximation
					prefilteredColor += textureLod( envMap, L, lod ).rgb * NdotL;
					totalWeight += NdotL;

				}

			}

			gl_FragColor = vec4( prefilteredColor / totalWeight, 1.0 );

		}
	`)}function Qy(){return jo("PMREMGGXIntegration",{envMap:{value:null},roughness:{value:0},sourceLod:{value:0},sourceSize:{value:lm}},`

		varying vec3 vWorldDirection;

		uniform samplerCube envMap;
		uniform float roughness;
		uniform float sourceLod;
		uniform int sourceSize;

		void main() {

			vec3 N = normalize( vWorldDirection );

			float alpha = roughness * roughness;
			float alpha2 = alpha * alpha;

			float texelSize = 2.0 / float( sourceSize );

			vec3 prefilteredColor = vec3( 0.0 );
			float totalWeight = 0.0;

			// Pair opposite texels: only the one in N's hemisphere contributes.
			for ( int face = 0; face < 3; face ++ ) {

				for ( int y = 0; y < sourceSize; y ++ ) {

					for ( int x = 0; x < sourceSize; x ++ ) {

						vec2 uv = ( vec2( x, y ) + 0.5 ) * texelSize - 1.0;
						vec3 texelDirection = face == 0 ? vec3( 1.0, uv ) : ( face == 1 ? vec3( uv.x, 1.0, uv.y ) : vec3( uv, 1.0 ) );

						float invDistance = inversesqrt( 1.0 + dot( uv, uv ) );
						float NdotL = dot( N, texelDirection );
						texelDirection *= NdotL < 0.0 ? - 1.0 : 1.0;
						NdotL = abs( NdotL ) * invDistance;

						// With V = N, NdotH squared is ( 1 + NdotL ) / 2. Common factors
						// in the GGX distribution and texel solid angle cancel when normalized.
						float d = 1.0 + alpha2 + ( alpha2 - 1.0 ) * NdotL;
						float weight = NdotL * invDistance * invDistance * invDistance / ( d * d );

						prefilteredColor += textureLod( envMap, texelDirection, sourceLod ).rgb * weight;
						totalWeight += weight;

					}

				}

			}

			gl_FragColor = vec4( prefilteredColor / totalWeight, 1.0 );

		}
	`)}function tv(){return jo("PMREMSphericalGaussianBlur",{envMap:{value:null},sigma:{value:0}},`

		#define SAMPLES ${Ky}
		#define GOLDEN_ANGLE 2.39996322973

		varying vec3 vWorldDirection;

		uniform samplerCube envMap;
		uniform float sigma;

		#include <common>

		void main() {

			vec3 outputDirection = normalize( vWorldDirection );

			vec3 up = abs( outputDirection.z ) < 0.999 ? vec3( 0.0, 0.0, 1.0 ) : vec3( 1.0, 0.0, 0.0 );
			vec3 tangent = normalize( cross( up, outputDirection ) );
			vec3 bitangent = cross( outputDirection, tangent );

			// Truncate the kernel at three standard deviations or at the antipode.
			float thetaMax = min( 3.0 * sigma, PI );
			float truncation = 1.0 - exp( - 0.5 * thetaMax * thetaMax / ( sigma * sigma ) );

			vec3 accumColor = vec3( 0.0 );
			float accumWeight = 0.0;

			for ( int i = 0; i < SAMPLES; i ++ ) {

				// Stratified inverse-CDF sampling of the Gaussian, placed on a golden-angle spiral.
				float stratum = ( float( i ) + 0.5 ) / float( SAMPLES );
				float theta = sigma * sqrt( - 2.0 * log( 1.0 - stratum * truncation ) );
				float phi = float( i ) * GOLDEN_ANGLE;

				vec3 offset = cos( phi ) * tangent + sin( phi ) * bitangent;
				vec3 sampleDirection = cos( theta ) * outputDirection + sin( theta ) * offset;

				// Correct the planar sample density to solid angle.
				float weight = sin( theta ) / theta;

				accumColor += weight * textureLod( envMap, sampleDirection, 0.0 ).rgb;
				accumWeight += weight;

			}

			gl_FragColor = vec4( accumColor / accumWeight, 1.0 );

		}
	`)}function Hp(){return jo("PMREMEquirectangularToCubemap",{envMap:{value:null}},`

		varying vec3 vWorldDirection;

		uniform sampler2D envMap;

		#include <common>

		void main() {

			// Average four subpixel samples to preserve small, bright features.
			vec3 direction = normalize( vWorldDirection );
			vec3 dx = dFdx( direction ) * 0.25;
			vec3 dy = dFdy( direction ) * 0.25;

			vec3 color = textureLod( envMap, equirectUv( normalize( direction - dx - dy ) ), 0.0 ).rgb;
			color += textureLod( envMap, equirectUv( normalize( direction + dx - dy ) ), 0.0 ).rgb;
			color += textureLod( envMap, equirectUv( normalize( direction - dx + dy ) ), 0.0 ).rgb;
			color += textureLod( envMap, equirectUv( normalize( direction + dx + dy ) ), 0.0 ).rgb;
			gl_FragColor = vec4( color * 0.25, 1.0 );

		}
	`)}function Gp(){return jo("PMREMCubemapToCubemap",{envMap:{value:null},flipEnvMap:{value:-1}},`

		varying vec3 vWorldDirection;

		uniform samplerCube envMap;
		uniform float flipEnvMap;

		void main() {

			gl_FragColor = vec4( textureCube( envMap, vec3( flipEnvMap * vWorldDirection.x, vWorldDirection.yz ) ).rgb, 1.0 );

		}
	`)}function ev(i){let t=new WeakMap,e=new WeakMap,n=null;function s(u,f=!1){return u==null?null:f?o(u):r(u)}function r(u){if(u&&u.isTexture){let f=u.mapping;if(f===Fr||f===Rc)if(t.has(u)){let m=t.get(u).texture;return a(m,u.mapping)}else{let m=u.image;if(m&&m.height>0){let y=new Jo(m.height);return y.fromEquirectangularTexture(i,u),t.set(u,y),u.addEventListener("dispose",l),a(y.texture,u.mapping)}else return null}}return u}function o(u){if(u&&u.isTexture&&u.isPMREMTexture!==!0){let f=u.mapping,m=f===Fr||f===Rc,y=f===Os||f===Nr;if(m||y){let p=e.get(u),g=p!==void 0?p.texture.pmremVersion:0;if(u.isRenderTargetTexture&&u.pmremVersion!==g)return n===null&&(n=new zr(i)),p=m?n.fromEquirectangular(u,p):n.fromCubemap(u,p),p.texture.pmremVersion=u.pmremVersion,e.set(u,p),p.texture;if(p!==void 0)return p.texture;{let x=u.image;return m&&x&&x.height>0||y&&x&&c(x)?(n===null&&(n=new zr(i)),p=m?n.fromEquirectangular(u):n.fromCubemap(u),p.texture.pmremVersion=u.pmremVersion,e.set(u,p),u.addEventListener("dispose",h),p.texture):null}}}return u}function a(u,f){return f===Fr?u.mapping=Os:f===Rc&&(u.mapping=Nr),u}function c(u){let f=0,m=6;for(let y=0;y<m;y++)u[y]!==void 0&&f++;return f===m}function l(u){let f=u.target;f.removeEventListener("dispose",l);let m=t.get(f);m!==void 0&&(t.delete(f),m.dispose())}function h(u){let f=u.target;f.removeEventListener("dispose",h);let m=e.get(f);m!==void 0&&(e.delete(f),m.dispose())}function d(){t=new WeakMap,e=new WeakMap,n!==null&&(n.dispose(),n=null)}return{get:s,dispose:d}}function nv(i){let t={};function e(n){if(t[n]!==void 0)return t[n];let s=i.getExtension(n);return t[n]=s,s}return{has:function(n){return e(n)!==null},init:function(){e("EXT_color_buffer_float"),e("WEBGL_clip_cull_distance"),e("OES_texture_float_linear"),e("EXT_color_buffer_half_float"),e("WEBGL_multisampled_render_to_texture"),e("WEBGL_render_shared_exponent")},get:function(n){let s=e(n);return s===null&&Es("WebGLRenderer: "+n+" extension not supported."),s}}}function iv(i,t,e,n){let s={},r=new WeakMap,o=new FinalizationRegistry(m=>delete s[m]);function a(m){c(m.target)}function c(m){m.index!==null&&t.remove(m.index);for(let p in m.attributes)t.remove(m.attributes[p]);m.removeEventListener("dispose",a),delete s[m.id],o.unregister(m);let y=r.get(m);y&&(t.remove(y),r.delete(m)),n.releaseStatesOfGeometry(m),m.isInstancedBufferGeometry===!0&&delete m._maxInstanceCount,e.memory.geometries--}function l(m,y){return s[y.id]!==void 0||(y.addEventListener("dispose",a),s[y.id]=new WeakRef(y),o.register(y,y.id,y),e.memory.geometries++),y}function h(m){let y=m.attributes;for(let p in y)t.update(y[p],i.ARRAY_BUFFER)}function d(m){let y=m.index,p=m.attributes.position,g=0;if(p===void 0)return;let x=y!==null?y.array.length:p.array.length/3-1,M=p.count>=65535?vo:yo,v=new M(Math.ceil(x/3)*6,1),E=v.array;if(y!==null){let _=y.array;g=y.version;for(let b=0,P=0;b<x;b+=3){let C=_[b+0],L=_[b+1],D=_[b+2];E[P++]=C,E[P++]=L,E[P++]=L,E[P++]=D,E[P++]=D,E[P++]=C}}else{g=p.version;for(let _=0,b=0;_<x;_+=3){let P=_+0,C=_+1,L=_+2;E[b++]=P,E[b++]=C,E[b++]=C,E[b++]=L,E[b++]=L,E[b++]=P}}v.version=g;let w=r.get(m);w&&t.remove(w),r.set(m,v)}function u(m){let y=r.get(m);if(y){let p=m.index;p!==null&&y.version<p.version&&d(m)}else d(m);return r.get(m)}function f(){for(let m in s){let y=s[m].deref();y!==void 0&&c(y)}}return{get:l,update:h,getWireframeAttribute:u,dispose:f}}function sv(i,t,e){let n;function s(d){n=d}let r,o;function a(d){r=d.type,o=d.bytesPerElement}function c(d,u){i.drawElements(n,u,r,d*o),e.update(u,n,1)}function l(d,u,f){f!==0&&(i.drawElementsInstanced(n,u,r,d*o,f),e.update(u,n,f))}function h(d,u,f){if(f===0)return;t.get("WEBGL_multi_draw").multiDrawElementsWEBGL(n,u,0,r,d,0,f);let y=0;for(let p=0;p<f;p++)y+=u[p];e.update(y,n,1)}this.setMode=s,this.setIndex=a,this.render=c,this.renderInstances=l,this.renderMultiDraw=h}function rv(i){let t={geometries:0,textures:0},e={frame:0,calls:0,triangles:0,points:0,lines:0};function n(r,o,a){switch(e.calls++,o){case i.TRIANGLES:e.triangles+=a*(r/3);break;case i.LINES:e.lines+=a*(r/2);break;case i.LINE_STRIP:e.lines+=a*(r-1);break;case i.LINE_LOOP:e.lines+=a*r;break;case i.POINTS:e.points+=a*r;break;default:Ot("WebGLInfo: Unknown draw mode:",o);break}}function s(){e.calls=0,e.triangles=0,e.points=0,e.lines=0}return{memory:t,render:e,programs:null,autoReset:!0,reset:s,update:n}}function ov(i,t,e){let n=new WeakMap,s=new le;function r(o,a,c){let l=o.morphTargetInfluences,h=a.morphAttributes.position||a.morphAttributes.normal||a.morphAttributes.color,d=h!==void 0?h.length:0,u=n.get(a);if(u===void 0||u.count!==d){let P=function(){_.dispose(),n.delete(a),a.removeEventListener("dispose",P)};u!==void 0&&u.texture.dispose();let f=a.morphAttributes.position!==void 0,m=a.morphAttributes.normal!==void 0,y=a.morphAttributes.color!==void 0,p=a.morphAttributes.position||[],g=a.morphAttributes.normal||[],x=a.morphAttributes.color||[],M=0;f===!0&&(M=1),m===!0&&(M=2),y===!0&&(M=3);let v=a.attributes.position.count*M,E=1;v>t.maxTextureSize&&(E=Math.ceil(v/t.maxTextureSize),v=t.maxTextureSize);let w=new Float32Array(v*E*4*d),_=new go(w,v,E,d);_.type=Bn,_.needsUpdate=!0;let b=M*4;for(let C=0;C<d;C++){let L=p[C],D=g[C],I=x[C],A=v*E*4*C;for(let U=0;U<L.count;U++){let O=U*b;f===!0&&(s.fromBufferAttribute(L,U),w[A+O+0]=s.x,w[A+O+1]=s.y,w[A+O+2]=s.z,w[A+O+3]=0),m===!0&&(s.fromBufferAttribute(D,U),w[A+O+4]=s.x,w[A+O+5]=s.y,w[A+O+6]=s.z,w[A+O+7]=0),y===!0&&(s.fromBufferAttribute(I,U),w[A+O+8]=s.x,w[A+O+9]=s.y,w[A+O+10]=s.z,w[A+O+11]=I.itemSize===4?s.w:1)}}u={count:d,texture:_,size:new Kt(v,E)},n.set(a,u),a.addEventListener("dispose",P)}if(o.isInstancedMesh===!0&&o.morphTexture!==null)c.getUniforms().setValue(i,"morphTexture",o.morphTexture,e);else{let f=0;for(let y=0;y<l.length;y++)f+=l[y];let m=a.morphTargetsRelative?1:1-f;c.getUniforms().setValue(i,"morphTargetBaseInfluence",m),c.getUniforms().setValue(i,"morphTargetInfluences",l)}c.getUniforms().setValue(i,"morphTargetsTexture",u.texture,e),c.getUniforms().setValue(i,"morphTargetsTextureSize",u.size)}return{update:r}}function av(i,t,e,n,s){let r=new WeakMap;function o(l){let h=s.render.frame,d=l.geometry,u=t.get(l,d);if(r.get(u)!==h&&(t.update(u),r.set(u,h)),l.isInstancedMesh&&(l.hasEventListener("dispose",c)===!1&&l.addEventListener("dispose",c),r.get(l)!==h&&(e.update(l.instanceMatrix,i.ARRAY_BUFFER),l.instanceColor!==null&&e.update(l.instanceColor,i.ARRAY_BUFFER),r.set(l,h))),l.isSkinnedMesh){let f=l.skeleton;r.get(f)!==h&&(f.update(),r.set(f,h))}return u}function a(){r=new WeakMap}function c(l){let h=l.target;h.removeEventListener("dispose",c),n.releaseStatesOfObject(h),e.remove(h.instanceMatrix),h.instanceColor!==null&&e.remove(h.instanceColor)}return{update:o,dispose:a}}function lv(i,t,e,n,s,r){let o=new On(t,e,{type:i,depthBuffer:s,stencilBuffer:r,samples:n?4:0,storeMultisampledDepthBuffer:!1,storeMultisampledStencilBuffer:!1,resolveDepthBuffer:!1,resolveStencilBuffer:!1}),a=null,c=null,l=null,h=new An;h.setAttribute("position",new mn([-1,3,0,-1,-1,0,3,-1,0],3)),h.setAttribute("uv",new mn([0,2,0,0,2,0],2));let d=new gc({uniforms:{tDiffuse:{value:null}},vertexShader:`
			precision highp float;

			uniform mat4 modelViewMatrix;
			uniform mat4 projectionMatrix;

			attribute vec3 position;
			attribute vec2 uv;

			varying vec2 vUv;

			void main() {
				vUv = uv;
				gl_Position = projectionMatrix * modelViewMatrix * vec4( position, 1.0 );
			}`,fragmentShader:`
			precision highp float;

			uniform sampler2D tDiffuse;

			varying vec2 vUv;

			#include <tonemapping_pars_fragment>
			#include <colorspace_pars_fragment>

			void main() {
				gl_FragColor = texture2D( tDiffuse, vUv );

				#ifdef LINEAR_TONE_MAPPING
					gl_FragColor.rgb = LinearToneMapping( gl_FragColor.rgb );
				#elif defined( REINHARD_TONE_MAPPING )
					gl_FragColor.rgb = ReinhardToneMapping( gl_FragColor.rgb );
				#elif defined( CINEON_TONE_MAPPING )
					gl_FragColor.rgb = CineonToneMapping( gl_FragColor.rgb );
				#elif defined( ACES_FILMIC_TONE_MAPPING )
					gl_FragColor.rgb = ACESFilmicToneMapping( gl_FragColor.rgb );
				#elif defined( AGX_TONE_MAPPING )
					gl_FragColor.rgb = AgXToneMapping( gl_FragColor.rgb );
				#elif defined( NEUTRAL_TONE_MAPPING )
					gl_FragColor.rgb = NeutralToneMapping( gl_FragColor.rgb );
				#elif defined( CUSTOM_TONE_MAPPING )
					gl_FragColor.rgb = CustomToneMapping( gl_FragColor.rgb );
				#endif

				#ifdef SRGB_TRANSFER
					gl_FragColor = sRGBTransferOETF( gl_FragColor );
				#endif
			}`,depthTest:!1,depthWrite:!1}),u=new _n(h,d),f=new Ns(-1,1,1,-1,0,1),m=null,y=null,p=!1,g,x=null,M=[],v=!1;this.setSize=function(E,w){o.setSize(E,w),a!==null&&a.setSize(E,w),c!==null&&c.setSize(E,w);for(let _=0;_<M.length;_++){let b=M[_];b.setSize&&b.setSize(E,w)}},this.setEffects=function(E){M=E,v=M.length>0&&M[0].isRenderPass===!0;let w=o.width,_=o.height;M.length>0&&a===null&&(a=new On(w,_,{type:ci,depthBuffer:!1,stencilBuffer:!1}),c=new On(w,_,{type:ci,depthBuffer:!1,stencilBuffer:!1}));let b=s===!0&&M.some(P=>P.needsDepthTexture===!0);b!==(o.depthTexture!==null)&&(b===!0&&l===null&&(l=new Ui(w,_),r===!0&&(l.format=Gi,l.type=ks)),o.dispose(),o.depthTexture=b?l:null,o.resolveDepthBuffer=b,o.storeMultisampledDepthBuffer=b);for(let P=0;P<M.length;P++){let C=M[P];C.setSize&&C.setSize(w,_),b&&C.needsDepthTexture===!0&&C.setDepthTexture&&C.setDepthTexture(l)}},this.begin=function(E,w){if(p||E.toneMapping===_i&&M.length===0)return!1;if(x=w,w!==null){let _=w.width,b=w.height;(o.width!==_||o.height!==b)&&this.setSize(_,b)}return v===!1&&E.setRenderTarget(o),g=E.toneMapping,E.toneMapping=_i,!0},this.hasRenderPass=function(){return v},this.end=function(E,w){E.toneMapping=g,p=!0;let _=o,b=a;for(let P=0;P<M.length;P++){let C=M[P];C.enabled!==!1&&(C.render(E,b,_,w),C.needsSwap!==!1&&(_=b,b=b===a?c:a))}if(m!==E.outputColorSpace||y!==E.toneMapping){m=E.outputColorSpace,y=E.toneMapping,d.defines={},Yt.getTransfer(m)===oe&&(d.defines.SRGB_TRANSFER="");let P=cv[y];P&&(d.defines[P]=""),d.needsUpdate=!0}d.uniforms.tDiffuse.value=_.texture,E.setRenderTarget(x),E.render(u,f),x=null,p=!1},this.isCompositing=function(){return p},this.dispose=function(){o.dispose(),a!==null&&a.dispose(),c!==null&&c.dispose(),h.dispose(),d.dispose()}}function Hr(i,t,e){let n=i[0];if(n<=0||n>0)return i;let s=t*e,r=Vp[s];if(r===void 0&&(r=new Float32Array(s),Vp[s]=r),t!==0){n.toArray(r,0);for(let o=1,a=0;o!==t;++o)a+=e,i[o].toArray(r,a)}return r}function He(i,t){if(i.length!==t.length)return!1;for(let e=0,n=i.length;e<n;e++)if(i[e]!==t[e])return!1;return!0}function Ge(i,t){for(let e=0,n=t.length;e<n;e++)i[e]=t[e]}function yl(i,t){let e=Wp[t];e===void 0&&(e=new Int32Array(t),Wp[t]=e);for(let n=0;n!==t;++n)e[n]=i.allocateTextureUnit();return e}function hv(i,t){let e=this.cache;e[0]!==t&&(i.uniform1f(this.addr,t),e[0]=t)}function uv(i,t){let e=this.cache;if(t.x!==void 0)(e[0]!==t.x||e[1]!==t.y)&&(i.uniform2f(this.addr,t.x,t.y),e[0]=t.x,e[1]=t.y);else{if(He(e,t))return;i.uniform2fv(this.addr,t),Ge(e,t)}}function dv(i,t){let e=this.cache;if(t.x!==void 0)(e[0]!==t.x||e[1]!==t.y||e[2]!==t.z)&&(i.uniform3f(this.addr,t.x,t.y,t.z),e[0]=t.x,e[1]=t.y,e[2]=t.z);else if(t.r!==void 0)(e[0]!==t.r||e[1]!==t.g||e[2]!==t.b)&&(i.uniform3f(this.addr,t.r,t.g,t.b),e[0]=t.r,e[1]=t.g,e[2]=t.b);else{if(He(e,t))return;i.uniform3fv(this.addr,t),Ge(e,t)}}function fv(i,t){let e=this.cache;if(t.x!==void 0)(e[0]!==t.x||e[1]!==t.y||e[2]!==t.z||e[3]!==t.w)&&(i.uniform4f(this.addr,t.x,t.y,t.z,t.w),e[0]=t.x,e[1]=t.y,e[2]=t.z,e[3]=t.w);else{if(He(e,t))return;i.uniform4fv(this.addr,t),Ge(e,t)}}function pv(i,t){let e=this.cache,n=t.elements;if(n===void 0){if(He(e,t))return;i.uniformMatrix2fv(this.addr,!1,t),Ge(e,t)}else{if(He(e,n))return;Yp.set(n),i.uniformMatrix2fv(this.addr,!1,Yp),Ge(e,n)}}function mv(i,t){let e=this.cache,n=t.elements;if(n===void 0){if(He(e,t))return;i.uniformMatrix3fv(this.addr,!1,t),Ge(e,t)}else{if(He(e,n))return;qp.set(n),i.uniformMatrix3fv(this.addr,!1,qp),Ge(e,n)}}function gv(i,t){let e=this.cache,n=t.elements;if(n===void 0){if(He(e,t))return;i.uniformMatrix4fv(this.addr,!1,t),Ge(e,t)}else{if(He(e,n))return;Xp.set(n),i.uniformMatrix4fv(this.addr,!1,Xp),Ge(e,n)}}function xv(i,t){let e=this.cache;e[0]!==t&&(i.uniform1i(this.addr,t),e[0]=t)}function _v(i,t){let e=this.cache;if(t.x!==void 0)(e[0]!==t.x||e[1]!==t.y)&&(i.uniform2i(this.addr,t.x,t.y),e[0]=t.x,e[1]=t.y);else{if(He(e,t))return;i.uniform2iv(this.addr,t),Ge(e,t)}}function yv(i,t){let e=this.cache;if(t.x!==void 0)(e[0]!==t.x||e[1]!==t.y||e[2]!==t.z)&&(i.uniform3i(this.addr,t.x,t.y,t.z),e[0]=t.x,e[1]=t.y,e[2]=t.z);else{if(He(e,t))return;i.uniform3iv(this.addr,t),Ge(e,t)}}function vv(i,t){let e=this.cache;if(t.x!==void 0)(e[0]!==t.x||e[1]!==t.y||e[2]!==t.z||e[3]!==t.w)&&(i.uniform4i(this.addr,t.x,t.y,t.z,t.w),e[0]=t.x,e[1]=t.y,e[2]=t.z,e[3]=t.w);else{if(He(e,t))return;i.uniform4iv(this.addr,t),Ge(e,t)}}function Mv(i,t){let e=this.cache;e[0]!==t&&(i.uniform1ui(this.addr,t),e[0]=t)}function bv(i,t){let e=this.cache;if(t.x!==void 0)(e[0]!==t.x||e[1]!==t.y)&&(i.uniform2ui(this.addr,t.x,t.y),e[0]=t.x,e[1]=t.y);else{if(He(e,t))return;i.uniform2uiv(this.addr,t),Ge(e,t)}}function Sv(i,t){let e=this.cache;if(t.x!==void 0)(e[0]!==t.x||e[1]!==t.y||e[2]!==t.z)&&(i.uniform3ui(this.addr,t.x,t.y,t.z),e[0]=t.x,e[1]=t.y,e[2]=t.z);else{if(He(e,t))return;i.uniform3uiv(this.addr,t),Ge(e,t)}}function Tv(i,t){let e=this.cache;if(t.x!==void 0)(e[0]!==t.x||e[1]!==t.y||e[2]!==t.z||e[3]!==t.w)&&(i.uniform4ui(this.addr,t.x,t.y,t.z,t.w),e[0]=t.x,e[1]=t.y,e[2]=t.z,e[3]=t.w);else{if(He(e,t))return;i.uniform4uiv(this.addr,t),Ge(e,t)}}function vl(i){return i.version===0&&(i.compareFunction=uu,i.needsUpdate=!0),i}function wv(i,t,e){let n=this.cache,s=e.allocateTextureUnit();n[0]!==s&&(i.uniform1i(this.addr,s),n[0]=s);let r;this.type===i.SAMPLER_2D_SHADOW?r=vl(um):r=hm,e.setTexture2D(t||r,s)}function Ev(i,t,e){let n=this.cache,s=e.allocateTextureUnit();n[0]!==s&&(i.uniform1i(this.addr,s),n[0]=s),e.setTexture3D(t||pm,s)}function Av(i,t,e){let n=this.cache,s=e.allocateTextureUnit();n[0]!==s&&(i.uniform1i(this.addr,s),n[0]=s);let r;this.type===i.SAMPLER_CUBE_SHADOW?r=vl(dm):r=mm,e.setTextureCube(t||r,s)}function Rv(i,t,e){let n=this.cache,s=e.allocateTextureUnit();n[0]!==s&&(i.uniform1i(this.addr,s),n[0]=s),e.setTexture2DArray(t||fm,s)}function Cv(i){switch(i){case 5126:return hv;case 35664:return uv;case 35665:return dv;case 35666:return fv;case 35674:return pv;case 35675:return mv;case 35676:return gv;case 5124:case 35670:return xv;case 35667:case 35671:return _v;case 35668:case 35672:return yv;case 35669:case 35673:return vv;case 5125:return Mv;case 36294:return bv;case 36295:return Sv;case 36296:return Tv;case 35678:case 36198:case 36298:case 36306:case 35682:return wv;case 35679:case 36299:case 36307:return Ev;case 35680:case 36300:case 36308:case 36293:return Av;case 36289:case 36303:case 36311:case 36292:return Rv}}function Pv(i,t){i.uniform1fv(this.addr,t)}function Iv(i,t){let e=Hr(t,this.size,2);i.uniform2fv(this.addr,e)}function Lv(i,t){let e=Hr(t,this.size,3);i.uniform3fv(this.addr,e)}function Dv(i,t){let e=Hr(t,this.size,4);i.uniform4fv(this.addr,e)}function Nv(i,t){let e=Hr(t,this.size,4);i.uniformMatrix2fv(this.addr,!1,e)}function Fv(i,t){let e=Hr(t,this.size,9);i.uniformMatrix3fv(this.addr,!1,e)}function Uv(i,t){let e=Hr(t,this.size,16);i.uniformMatrix4fv(this.addr,!1,e)}function Ov(i,t){i.uniform1iv(this.addr,t)}function Bv(i,t){i.uniform2iv(this.addr,t)}function kv(i,t){i.uniform3iv(this.addr,t)}function zv(i,t){i.uniform4iv(this.addr,t)}function Hv(i,t){i.uniform1uiv(this.addr,t)}function Gv(i,t){i.uniform2uiv(this.addr,t)}function Vv(i,t){i.uniform3uiv(this.addr,t)}function Wv(i,t){i.uniform4uiv(this.addr,t)}function Xv(i,t,e){let n=this.cache,s=t.length,r=yl(e,s);He(n,r)||(i.uniform1iv(this.addr,r),Ge(n,r));let o;this.type===i.SAMPLER_2D_SHADOW?o=vl(um):o=hm;for(let a=0;a!==s;++a)e.setTexture2D(t[a]||o,r[a])}function qv(i,t,e){let n=this.cache,s=t.length,r=yl(e,s);He(n,r)||(i.uniform1iv(this.addr,r),Ge(n,r));for(let o=0;o!==s;++o)e.setTexture3D(t[o]||pm,r[o])}function Yv(i,t,e){let n=this.cache,s=t.length,r=yl(e,s);He(n,r)||(i.uniform1iv(this.addr,r),Ge(n,r));let o;this.type===i.SAMPLER_CUBE_SHADOW?o=vl(dm):o=mm;for(let a=0;a!==s;++a)e.setTextureCube(t[a]||o,r[a])}function Kv(i,t,e){let n=this.cache,s=t.length,r=yl(e,s);He(n,r)||(i.uniform1iv(this.addr,r),Ge(n,r));for(let o=0;o!==s;++o)e.setTexture2DArray(t[o]||fm,r[o])}function Zv(i){switch(i){case 5126:return Pv;case 35664:return Iv;case 35665:return Lv;case 35666:return Dv;case 35674:return Nv;case 35675:return Fv;case 35676:return Uv;case 5124:case 35670:return Ov;case 35667:case 35671:return Bv;case 35668:case 35672:return kv;case 35669:case 35673:return zv;case 5125:return Hv;case 36294:return Gv;case 36295:return Vv;case 36296:return Wv;case 35678:case 36198:case 36298:case 36306:case 35682:return Xv;case 35679:case 36299:case 36307:return qv;case 35680:case 36300:case 36308:case 36293:return Yv;case 36289:case 36303:case 36311:case 36292:return Kv}}function Kp(i,t){i.seq.push(t),i.map[t.id]=t}function $v(i,t,e){let n=i.name,s=n.length;for(Ru.lastIndex=0;;){let r=Ru.exec(n),o=Ru.lastIndex,a=r[1],c=r[2]==="]",l=r[3];if(c&&(a=a|0),l===void 0||l==="["&&o+2===s){Kp(e,l===void 0?new Pu(a,i,t):new Iu(a,i,t));break}else{let d=e.map[a];d===void 0&&(d=new Lu(a),Kp(e,d)),e=d}}}function Zp(i,t,e){let n=i.createShader(t);return i.shaderSource(n,e),i.compileShader(n),n}function Qv(i,t){let e=i.split(`
`),n=[],s=Math.max(t-6,0),r=Math.min(t+6,e.length);for(let o=s;o<r;o++){let a=o+1;n.push(`${a===t?">":" "} ${a}: ${e[o]}`)}return n.join(`
`)}function tM(i){Yt._getMatrix($p,Yt.workingColorSpace,i);let t=`mat3( ${$p.elements.map(e=>e.toFixed(4))} )`;switch(Yt.getTransfer(i)){case po:return[t,"LinearTransferOETF"];case oe:return[t,"sRGBTransferOETF"];default:return Pt("WebGLProgram: Unsupported color space: ",i),[t,"LinearTransferOETF"]}}function Jp(i,t,e){let n=i.getShaderParameter(t,i.COMPILE_STATUS),r=(i.getShaderInfoLog(t)||"").trim();if(n&&r==="")return"";let o=/ERROR: 0:(\d+)/.exec(r);if(o){let a=parseInt(o[1]);return e.toUpperCase()+`

`+r+`

`+Qv(i.getShaderSource(t),a)}else return r}function eM(i,t){let e=tM(t);return[`vec4 ${i}( vec4 value ) {`,`	return ${e[1]}( vec4( ${e[0]} * value.rgb, value.a ) );`,"}"].join(`
`)}function iM(i,t){let e=nM[t];return e===void 0?(Pt("WebGLProgram: Unsupported toneMapping:",t),"vec3 "+i+"( vec3 color ) { return LinearToneMapping( color ); }"):"vec3 "+i+"( vec3 color ) { return "+e+"ToneMapping( color ); }"}function sM(){Yt.getLuminanceCoefficients(xl);let i=xl.x.toFixed(4),t=xl.y.toFixed(4),e=xl.z.toFixed(4);return["float luminance( const in vec3 rgb ) {",`	const vec3 weights = vec3( ${i}, ${t}, ${e} );`,"	return dot( weights, rgb );","}"].join(`
`)}function rM(i){return[i.extensionClipCullDistance?"#extension GL_ANGLE_clip_cull_distance : require":"",i.extensionMultiDraw?"#extension GL_ANGLE_multi_draw : require":""].filter($o).join(`
`)}function oM(i){let t=[];for(let e in i){let n=i[e];n!==!1&&t.push("#define "+e+" "+n)}return t.join(`
`)}function aM(i,t){let e={},n=i.getProgramParameter(t,i.ACTIVE_ATTRIBUTES);for(let s=0;s<n;s++){let r=i.getActiveAttrib(t,s),o=r.name,a=1;r.type===i.FLOAT_MAT2&&(a=2),r.type===i.FLOAT_MAT3&&(a=3),r.type===i.FLOAT_MAT4&&(a=4),e[o]={type:r.type,location:i.getAttribLocation(t,o),locationSize:a}}return e}function $o(i){return i!==""}function jp(i,t){let e=t.numSpotLightShadows+t.numSpotLightMaps-t.numSpotLightShadowsWithMaps;return i.replace(/NUM_SUN_LIGHTS/g,t.numSunLights).replace(/NUM_DIR_LIGHTS/g,t.numDirLights).replace(/NUM_SPOT_LIGHTS/g,t.numSpotLights).replace(/NUM_SPOT_LIGHT_MAPS/g,t.numSpotLightMaps).replace(/NUM_SPOT_LIGHT_COORDS/g,e).replace(/NUM_RECT_AREA_LIGHTS/g,t.numRectAreaLights).replace(/NUM_POINT_LIGHTS/g,t.numPointLights).replace(/NUM_HEMI_LIGHTS/g,t.numHemiLights).replace(/NUM_SUN_LIGHT_SHADOWS/g,t.numSunLightShadows).replace(/NUM_DIR_LIGHT_SHADOWS/g,t.numDirLightShadows).replace(/NUM_SPOT_LIGHT_SHADOWS_WITH_MAPS/g,t.numSpotLightShadowsWithMaps).replace(/NUM_SPOT_LIGHT_SHADOWS/g,t.numSpotLightShadows).replace(/NUM_POINT_LIGHT_SHADOWS/g,t.numPointLightShadows).replace(/NUM_LIGHT_PROBE_GRIDS/g,t.numLightProbeGrids)}function Qp(i,t){return i.replace(/NUM_CLIPPING_PLANES/g,t.numClippingPlanes).replace(/UNION_CLIPPING_PLANES/g,t.numClippingPlanes-t.numClipIntersection)}function Du(i){return i.replace(cM,lM)}function lM(i,t){let e=qt[t];if(e===void 0)throw new Error("THREE.WebGLProgram: Can not resolve #include <"+t+">");return Du(e)}function tm(i){return i.replace(hM,uM)}function uM(i,t,e,n){let s="";for(let r=parseInt(t);r<parseInt(e);r++)s+=n.replace(/\[\s*i\s*\]/g,"[ "+r+" ]").replace(/UNROLLED_LOOP_INDEX/g,r);return s}function em(i){let t=`precision ${i.precision} float;
	precision ${i.precision} int;
	precision ${i.precision} sampler2D;
	precision ${i.precision} samplerCube;
	precision ${i.precision} sampler3D;
	precision ${i.precision} sampler2DArray;
	precision ${i.precision} sampler2DShadow;
	precision ${i.precision} samplerCubeShadow;
	precision ${i.precision} sampler2DArrayShadow;
	precision ${i.precision} isampler2D;
	precision ${i.precision} isampler3D;
	precision ${i.precision} isamplerCube;
	precision ${i.precision} isampler2DArray;
	precision ${i.precision} usampler2D;
	precision ${i.precision} usampler3D;
	precision ${i.precision} usamplerCube;
	precision ${i.precision} usampler2DArray;
	`;return i.precision==="highp"?t+=`
#define HIGH_PRECISION`:i.precision==="mediump"?t+=`
#define MEDIUM_PRECISION`:i.precision==="lowp"&&(t+=`
#define LOW_PRECISION`),t}function fM(i){return dM[i.shadowMapType]||"SHADOWMAP_TYPE_BASIC"}function mM(i){return i.envMap===!1?"ENVMAP_MODE_REFLECTION":pM[i.envMapMode]||"ENVMAP_MODE_REFLECTION"}function xM(i){return i.envMap===!1?"ENVMAP_BLENDING_NONE":gM[i.combine]||"ENVMAP_BLENDING_NONE"}function _M(i,t,e,n){let s=i.getContext(),r=e.defines,o=e.vertexShader,a=e.fragmentShader,c=fM(e),l=e.envMapPMREM===!0?"ENVMAP_TYPE_PMREM":"ENVMAP_TYPE_CUBE",h=mM(e),d=xM(e),u=rM(e),f=oM(r),m=s.createProgram(),y,p,g=e.glslVersion?"#version "+e.glslVersion+`
`:"";e.isRawShaderMaterial?(y=["#define SHADER_TYPE "+e.shaderType,"#define SHADER_NAME "+e.shaderName,f].filter($o).join(`
`),y.length>0&&(y+=`
`),p=["#define SHADER_TYPE "+e.shaderType,"#define SHADER_NAME "+e.shaderName,f].filter($o).join(`
`),p.length>0&&(p+=`
`)):(y=[em(e),"#define SHADER_TYPE "+e.shaderType,"#define SHADER_NAME "+e.shaderName,f,e.extensionClipCullDistance?"#define USE_CLIP_DISTANCE":"",e.batching?"#define USE_BATCHING":"",e.batchingColor?"#define USE_BATCHING_COLOR":"",e.instancing?"#define USE_INSTANCING":"",e.instancingColor?"#define USE_INSTANCING_COLOR":"",e.instancingMorph?"#define USE_INSTANCING_MORPH":"",e.useFog&&e.fog?"#define USE_FOG":"",e.useFog&&e.fogExp2?"#define FOG_EXP2":"",e.map?"#define USE_MAP":"",e.envMap?"#define USE_ENVMAP":"",e.envMap?"#define "+h:"",e.lightMap?"#define USE_LIGHTMAP":"",e.aoMap?"#define USE_AOMAP":"",e.bumpMap?"#define USE_BUMPMAP":"",e.normalMap?"#define USE_NORMALMAP":"",e.normalMapObjectSpace?"#define USE_NORMALMAP_OBJECTSPACE":"",e.normalMapTangentSpace?"#define USE_NORMALMAP_TANGENTSPACE":"",e.displacementMap?"#define USE_DISPLACEMENTMAP":"",e.emissiveMap?"#define USE_EMISSIVEMAP":"",e.anisotropy?"#define USE_ANISOTROPY":"",e.anisotropyMap?"#define USE_ANISOTROPYMAP":"",e.clearcoatMap?"#define USE_CLEARCOATMAP":"",e.clearcoatRoughnessMap?"#define USE_CLEARCOAT_ROUGHNESSMAP":"",e.clearcoatNormalMap?"#define USE_CLEARCOAT_NORMALMAP":"",e.diffuseRoughnessMap?"#define USE_DIFFUSE_ROUGHNESSMAP":"",e.iridescenceMap?"#define USE_IRIDESCENCEMAP":"",e.iridescenceThicknessMap?"#define USE_IRIDESCENCE_THICKNESSMAP":"",e.specularMap?"#define USE_SPECULARMAP":"",e.specularColorMap?"#define USE_SPECULAR_COLORMAP":"",e.specularIntensityMap?"#define USE_SPECULAR_INTENSITYMAP":"",e.roughnessMap?"#define USE_ROUGHNESSMAP":"",e.metalnessMap?"#define USE_METALNESSMAP":"",e.alphaMap?"#define USE_ALPHAMAP":"",e.alphaHash?"#define USE_ALPHAHASH":"",e.transmission?"#define USE_TRANSMISSION":"",e.transmissionMap?"#define USE_TRANSMISSIONMAP":"",e.thicknessMap?"#define USE_THICKNESSMAP":"",e.sheenColorMap?"#define USE_SHEEN_COLORMAP":"",e.sheenRoughnessMap?"#define USE_SHEEN_ROUGHNESSMAP":"",e.mapUv?"#define MAP_UV "+e.mapUv:"",e.alphaMapUv?"#define ALPHAMAP_UV "+e.alphaMapUv:"",e.lightMapUv?"#define LIGHTMAP_UV "+e.lightMapUv:"",e.aoMapUv?"#define AOMAP_UV "+e.aoMapUv:"",e.emissiveMapUv?"#define EMISSIVEMAP_UV "+e.emissiveMapUv:"",e.bumpMapUv?"#define BUMPMAP_UV "+e.bumpMapUv:"",e.normalMapUv?"#define NORMALMAP_UV "+e.normalMapUv:"",e.displacementMapUv?"#define DISPLACEMENTMAP_UV "+e.displacementMapUv:"",e.metalnessMapUv?"#define METALNESSMAP_UV "+e.metalnessMapUv:"",e.roughnessMapUv?"#define ROUGHNESSMAP_UV "+e.roughnessMapUv:"",e.anisotropyMapUv?"#define ANISOTROPYMAP_UV "+e.anisotropyMapUv:"",e.clearcoatMapUv?"#define CLEARCOATMAP_UV "+e.clearcoatMapUv:"",e.clearcoatNormalMapUv?"#define CLEARCOAT_NORMALMAP_UV "+e.clearcoatNormalMapUv:"",e.clearcoatRoughnessMapUv?"#define CLEARCOAT_ROUGHNESSMAP_UV "+e.clearcoatRoughnessMapUv:"",e.diffuseRoughnessMapUv?"#define DIFFUSE_ROUGHNESSMAP_UV "+e.diffuseRoughnessMapUv:"",e.iridescenceMapUv?"#define IRIDESCENCEMAP_UV "+e.iridescenceMapUv:"",e.iridescenceThicknessMapUv?"#define IRIDESCENCE_THICKNESSMAP_UV "+e.iridescenceThicknessMapUv:"",e.sheenColorMapUv?"#define SHEEN_COLORMAP_UV "+e.sheenColorMapUv:"",e.sheenRoughnessMapUv?"#define SHEEN_ROUGHNESSMAP_UV "+e.sheenRoughnessMapUv:"",e.specularMapUv?"#define SPECULARMAP_UV "+e.specularMapUv:"",e.specularColorMapUv?"#define SPECULAR_COLORMAP_UV "+e.specularColorMapUv:"",e.specularIntensityMapUv?"#define SPECULAR_INTENSITYMAP_UV "+e.specularIntensityMapUv:"",e.transmissionMapUv?"#define TRANSMISSIONMAP_UV "+e.transmissionMapUv:"",e.thicknessMapUv?"#define THICKNESSMAP_UV "+e.thicknessMapUv:"",e.vertexTangents&&e.flatShading===!1?"#define USE_TANGENT":"",e.vertexNormals?"#define HAS_NORMAL":"",e.vertexColors?"#define USE_COLOR":"",e.vertexAlphas?"#define USE_COLOR_ALPHA":"",e.vertexUv1s?"#define USE_UV1":"",e.vertexUv2s?"#define USE_UV2":"",e.vertexUv3s?"#define USE_UV3":"",e.pointsUvs?"#define USE_POINTS_UV":"",e.flatShading?"#define FLAT_SHADED":"",e.skinning?"#define USE_SKINNING":"",e.morphTargets?"#define USE_MORPHTARGETS":"",e.morphNormals&&e.flatShading===!1?"#define USE_MORPHNORMALS":"",e.morphColors?"#define USE_MORPHCOLORS":"",e.morphTargetsCount>0?"#define MORPHTARGETS_TEXTURE_STRIDE "+e.morphTextureStride:"",e.morphTargetsCount>0?"#define MORPHTARGETS_COUNT "+e.morphTargetsCount:"",e.doubleSided?"#define DOUBLE_SIDED":"",e.flipSided?"#define FLIP_SIDED":"",e.shadowMapEnabled?"#define USE_SHADOWMAP":"",e.shadowMapEnabled?"#define "+c:"",e.sizeAttenuation?"#define USE_SIZEATTENUATION":"",e.numLightProbes>0?"#define USE_LIGHT_PROBES":"",e.logarithmicDepthBuffer?"#define USE_LOGARITHMIC_DEPTH_BUFFER":"",e.reversedDepthBuffer?"#define USE_REVERSED_DEPTH_BUFFER":"","uniform mat4 modelMatrix;","uniform mat4 modelViewMatrix;","uniform mat4 projectionMatrix;","uniform mat4 viewMatrix;","uniform mat3 normalMatrix;","uniform vec3 cameraPosition;","uniform bool isOrthographic;","#ifdef USE_INSTANCING","	attribute mat4 instanceMatrix;","#endif","#ifdef USE_INSTANCING_COLOR","	attribute vec3 instanceColor;","#endif","#ifdef USE_INSTANCING_MORPH","	uniform sampler2D morphTexture;","#endif","attribute vec3 position;","attribute vec3 normal;","attribute vec2 uv;","#ifdef USE_UV1","	attribute vec2 uv1;","#endif","#ifdef USE_UV2","	attribute vec2 uv2;","#endif","#ifdef USE_UV3","	attribute vec2 uv3;","#endif","#ifdef USE_TANGENT","	attribute vec4 tangent;","#endif","#if defined( USE_COLOR_ALPHA )","	attribute vec4 color;","#elif defined( USE_COLOR )","	attribute vec3 color;","#endif","#ifdef USE_SKINNING","	attribute vec4 skinIndex;","	attribute vec4 skinWeight;","#endif",`
`].filter($o).join(`
`),p=[em(e),"#define SHADER_TYPE "+e.shaderType,"#define SHADER_NAME "+e.shaderName,f,e.useFog&&e.fog?"#define USE_FOG":"",e.useFog&&e.fogExp2?"#define FOG_EXP2":"",e.alphaToCoverage?"#define ALPHA_TO_COVERAGE":"",e.map?"#define USE_MAP":"",e.matcap?"#define USE_MATCAP":"",e.envMap?"#define USE_ENVMAP":"",e.envMap?"#define "+l:"",e.envMap?"#define "+h:"",e.envMap?"#define "+d:"",e.envMapPMREM?"#define ENVMAP_MAX_LOD "+e.envMapMaxLod+".0":"",e.envMapPMREM?"#define ENVMAP_SIZE "+e.envMapSize+".0":"",e.lightMap?"#define USE_LIGHTMAP":"",e.aoMap?"#define USE_AOMAP":"",e.bumpMap?"#define USE_BUMPMAP":"",e.normalMap?"#define USE_NORMALMAP":"",e.normalMapObjectSpace?"#define USE_NORMALMAP_OBJECTSPACE":"",e.normalMapTangentSpace?"#define USE_NORMALMAP_TANGENTSPACE":"",e.packedNormalMap?"#define USE_PACKED_NORMALMAP":"",e.emissiveMap?"#define USE_EMISSIVEMAP":"",e.anisotropy?"#define USE_ANISOTROPY":"",e.anisotropyMap?"#define USE_ANISOTROPYMAP":"",e.clearcoat?"#define USE_CLEARCOAT":"",e.clearcoatMap?"#define USE_CLEARCOATMAP":"",e.clearcoatRoughnessMap?"#define USE_CLEARCOAT_ROUGHNESSMAP":"",e.clearcoatNormalMap?"#define USE_CLEARCOAT_NORMALMAP":"",e.diffuseRoughness?"#define USE_DIFFUSE_ROUGHNESS":"",e.diffuseRoughnessMap?"#define USE_DIFFUSE_ROUGHNESSMAP":"",e.dispersion?"#define USE_DISPERSION":"",e.retroreflection?"#define USE_RETROREFLECTION":"",e.iridescence?"#define USE_IRIDESCENCE":"",e.iridescenceMap?"#define USE_IRIDESCENCEMAP":"",e.iridescenceThicknessMap?"#define USE_IRIDESCENCE_THICKNESSMAP":"",e.specularMap?"#define USE_SPECULARMAP":"",e.specularColorMap?"#define USE_SPECULAR_COLORMAP":"",e.specularIntensityMap?"#define USE_SPECULAR_INTENSITYMAP":"",e.roughnessMap?"#define USE_ROUGHNESSMAP":"",e.metalnessMap?"#define USE_METALNESSMAP":"",e.alphaMap?"#define USE_ALPHAMAP":"",e.alphaTest?"#define USE_ALPHATEST":"",e.alphaHash?"#define USE_ALPHAHASH":"",e.sheen?"#define USE_SHEEN":"",e.sheenColorMap?"#define USE_SHEEN_COLORMAP":"",e.sheenRoughnessMap?"#define USE_SHEEN_ROUGHNESSMAP":"",e.transmission?"#define USE_TRANSMISSION":"",e.transmissionMap?"#define USE_TRANSMISSIONMAP":"",e.thicknessMap?"#define USE_THICKNESSMAP":"",e.vertexTangents&&e.flatShading===!1?"#define USE_TANGENT":"",e.vertexColors||e.instancingColor?"#define USE_COLOR":"",e.vertexAlphas||e.batchingColor?"#define USE_COLOR_ALPHA":"",e.vertexUv1s?"#define USE_UV1":"",e.vertexUv2s?"#define USE_UV2":"",e.vertexUv3s?"#define USE_UV3":"",e.pointsUvs?"#define USE_POINTS_UV":"",e.gradientMap?"#define USE_GRADIENTMAP":"",e.flatShading?"#define FLAT_SHADED":"",e.doubleSided?"#define DOUBLE_SIDED":"",e.flipSided?"#define FLIP_SIDED":"",e.shadowMapEnabled?"#define USE_SHADOWMAP":"",e.shadowMapEnabled?"#define "+c:"",e.premultipliedAlpha?"#define PREMULTIPLIED_ALPHA":"",e.numLightProbes>0?"#define USE_LIGHT_PROBES":"",e.decodeVideoTexture?"#define DECODE_VIDEO_TEXTURE":"",e.decodeVideoTextureEmissive?"#define DECODE_VIDEO_TEXTURE_EMISSIVE":"",e.logarithmicDepthBuffer?"#define USE_LOGARITHMIC_DEPTH_BUFFER":"",e.reversedDepthBuffer?"#define USE_REVERSED_DEPTH_BUFFER":"","uniform mat4 viewMatrix;","uniform vec3 cameraPosition;","uniform bool isOrthographic;",e.toneMapping!==_i?"#define TONE_MAPPING":"",e.toneMapping!==_i?qt.tonemapping_pars_fragment:"",e.toneMapping!==_i?iM("toneMapping",e.toneMapping):"",e.dithering?"#define DITHERING":"",e.opaque?"#define OPAQUE":"",qt.colorspace_pars_fragment,eM("linearToOutputTexel",e.outputColorSpace),sM(),e.useDepthPacking?"#define DEPTH_PACKING "+e.depthPacking:"",`
`].filter($o).join(`
`)),o=Du(o),o=jp(o,e),o=Qp(o,e),a=Du(a),a=jp(a,e),a=Qp(a,e),o=tm(o),a=tm(a),e.isRawShaderMaterial!==!0&&(g=`#version 300 es
`,y=[u,"#define attribute in","#define varying out","#define texture2D texture"].join(`
`)+`
`+y,p=["#define varying in",e.glslVersion===fu?"":"layout(location = 0) out highp vec4 pc_fragColor;",e.glslVersion===fu?"":"#define gl_FragColor pc_fragColor","#define gl_FragDepthEXT gl_FragDepth","#define texture2D texture","#define textureCube texture","#define texture2DProj textureProj","#define texture2DLodEXT textureLod","#define texture2DProjLodEXT textureProjLod","#define textureCubeLodEXT textureLod","#define texture2DGradEXT textureGrad","#define texture2DProjGradEXT textureProjGrad","#define textureCubeGradEXT textureGrad"].join(`
`)+`
`+p);let x=g+y+o,M=g+p+a,v=Zp(s,s.VERTEX_SHADER,x),E=Zp(s,s.FRAGMENT_SHADER,M);s.attachShader(m,v),s.attachShader(m,E),e.index0AttributeName!==void 0?s.bindAttribLocation(m,0,e.index0AttributeName):e.hasPositionAttribute===!0&&s.bindAttribLocation(m,0,"position"),s.linkProgram(m);function w(C){if(i.debug.checkShaderErrors){let L=s.getProgramInfoLog(m)||"",D=s.getShaderInfoLog(v)||"",I=s.getShaderInfoLog(E)||"",A=L.trim(),U=D.trim(),O=I.trim(),B=!0,$=!0;if(s.getProgramParameter(m,s.LINK_STATUS)===!1)if(B=!1,typeof i.debug.onShaderError=="function")i.debug.onShaderError(s,m,v,E);else{let z=Jp(s,v,"vertex"),V=Jp(s,E,"fragment");Ot("WebGLProgram: Shader Error "+s.getError()+" - VALIDATE_STATUS "+s.getProgramParameter(m,s.VALIDATE_STATUS)+`

Material Name: `+C.name+`
Material Type: `+C.type+`

Program Info Log: `+A+`
`+z+`
`+V)}else A!==""?Pt("WebGLProgram: Program Info Log:",A):(U===""||O==="")&&($=!1);$&&(C.diagnostics={runnable:B,programLog:A,vertexShader:{log:U,prefix:y},fragmentShader:{log:O,prefix:p}})}s.deleteShader(v),s.deleteShader(E),_=new kr(s,m),b=aM(s,m)}let _;this.getUniforms=function(){return _===void 0&&w(this),_};let b;this.getAttributes=function(){return b===void 0&&w(this),b};let P=e.rendererExtensionParallelShaderCompile===!1;return this.isReady=function(){return P===!1&&(P=s.getProgramParameter(m,Jv)),P},this.destroy=function(){n.releaseStatesOfProgram(this),s.deleteProgram(m),this.program=void 0},this.type=e.shaderType,this.name=e.shaderName,this.id=jv++,this.cacheKey=t,this.usedTimes=1,this.program=m,this.vertexShader=v,this.fragmentShader=E,this}function vM(i){return i===us||i===qo||i===Yo}function MM(i,t,e,n,s,r){let o=new xo,a=new Nu,c=new Set,l=[],h=new Map,d=n.logarithmicDepthBuffer,u={MeshDepthMaterial:"depth",MeshDistanceMaterial:"distance",MeshNormalMaterial:"normal",MeshBasicMaterial:"basic",MeshLambertMaterial:"lambert",MeshPhongMaterial:"phong",MeshToonMaterial:"toon",MeshStandardMaterial:"physical",MeshPhysicalMaterial:"physical",MeshMatcapMaterial:"matcap",LineBasicMaterial:"basic",LineDashedMaterial:"dashed",PointsMaterial:"points",ShadowMaterial:"shadow",SpriteMaterial:"sprite"};function f(_){return c.add(_),_===0?"uv":`uv${_}`}function m(_,b,P,C,L,D){let I=C.fog,A=L.geometry,U=_.isMeshStandardMaterial||_.isMeshLambertMaterial||_.isMeshPhongMaterial?C.environment:null,O=_.isMeshStandardMaterial||_.isMeshLambertMaterial&&!_.envMap||_.isMeshPhongMaterial&&!_.envMap,B=t.get(_.envMap||U,O),$=u[_.type],z=n.precision;_.precision!==null&&(z=n.getMaxPrecision(_.precision),z!==_.precision&&Pt("WebGLProgram.getParameters:",_.precision,"not supported, using",z,"instead."));let V=A.morphAttributes.position||A.morphAttributes.normal||A.morphAttributes.color,Z=V!==void 0?V.length:0,ct=0;A.morphAttributes.position!==void 0&&(ct=1),A.morphAttributes.normal!==void 0&&(ct=2),A.morphAttributes.color!==void 0&&(ct=3);let Tt,Y,Q,it;if($){let yt=Mi[$];Tt=yt.vertexShader,Y=yt.fragmentShader}else{Tt=_.vertexShader,Y=_.fragmentShader;let yt=a.getVertexShaderStage(_),ce=a.getFragmentShaderStage(_);a.update(_,yt,ce),Q=yt.id,it=ce.id}let gt=i.getRenderTarget(),ot=i.state.buffers.depth.getReversed(),Lt=L.isInstancedMesh===!0,re=L.isBatchedMesh===!0,bt=!!_.map,jt=!!_.matcap,Qt=!!B,Ut=Qt&&B.isPMREMTexture===!0,me=!!_.aoMap,ae=!!_.lightMap,Re=!!_.bumpMap&&_.wireframe===!1,de=!!_.normalMap,li=!!_.displacementMap,Ve=!!_.emissiveMap,kn=!!_.metalnessMap,zn=!!_.roughnessMap,Hn=_.anisotropy>0,k=_.clearcoat>0,Gn=_.diffuseRoughness>0,be=_.dispersion>0,Se=_.retroreflectivity>0,_t=_.iridescence>0,Ue=_.sheen>0,Nt=_.transmission>0,Ht=Hn&&!!_.anisotropyMap,R=k&&!!_.clearcoatMap,S=k&&!!_.clearcoatNormalMap,W=k&&!!_.clearcoatRoughnessMap,st=Gn&&!!_.diffuseRoughnessMap,nt=_t&&!!_.iridescenceMap,lt=_t&&!!_.iridescenceThicknessMap,pt=Ue&&!!_.sheenColorMap,j=Ue&&!!_.sheenRoughnessMap,tt=!!_.specularMap,ut=!!_.specularColorMap,N=!!_.specularIntensityMap,et=Nt&&!!_.transmissionMap,J=Nt&&!!_.thicknessMap,dt=!!_.gradientMap,at=!!_.alphaMap,ht=_.alphaTest>0,It=!!_.alphaHash,Xt=!!_.extensions,rt=_i;_.toneMapped&&(gt===null||gt.isXRRenderTarget===!0)&&(rt=i.toneMapping);let Dt=Ut?B.isCompressedCubeTexture?B.image[0].mipmaps:B.mipmaps:null,Wt={shaderID:$,shaderType:_.type,shaderName:_.name,vertexShader:Tt,fragmentShader:Y,defines:_.defines,customVertexShaderID:Q,customFragmentShaderID:it,isRawShaderMaterial:_.isRawShaderMaterial===!0,glslVersion:_.glslVersion,precision:z,batching:re,batchingColor:re&&L._colorsTexture!==null,instancing:Lt,instancingColor:Lt&&L.instanceColor!==null,instancingMorph:Lt&&L.morphTexture!==null,outputColorSpace:gt===null?i.outputColorSpace:gt.isXRRenderTarget===!0?gt.texture.colorSpace:Yt.workingColorSpace,alphaToCoverage:!!_.alphaToCoverage,map:bt,matcap:jt,envMap:Qt,envMapMode:Qt&&B.mapping,envMapPMREM:Ut,envMapMaxLod:Ut?Dt.length-1:null,envMapSize:Ut?Dt[0].width:null,aoMap:me,lightMap:ae,bumpMap:Re,normalMap:de,displacementMap:li,emissiveMap:Ve,normalMapObjectSpace:de&&_.normalMapType===Tp,normalMapTangentSpace:de&&_.normalMapType===fl,packedNormalMap:de&&_.normalMapType===fl&&vM(_.normalMap.format),metalnessMap:kn,roughnessMap:zn,anisotropy:Hn,anisotropyMap:Ht,clearcoat:k,clearcoatMap:R,clearcoatNormalMap:S,clearcoatRoughnessMap:W,diffuseRoughness:Gn,diffuseRoughnessMap:st,dispersion:be,retroreflection:Se,iridescence:_t,iridescenceMap:nt,iridescenceThicknessMap:lt,sheen:Ue,sheenColorMap:pt,sheenRoughnessMap:j,specularMap:tt,specularColorMap:ut,specularIntensityMap:N,transmission:Nt,transmissionMap:et,thicknessMap:J,gradientMap:dt,opaque:_.transparent===!1&&_.blending===Dr&&_.alphaToCoverage===!1,alphaMap:at,alphaTest:ht,alphaHash:It,combine:_.combine,mapUv:bt&&f(_.map.channel),aoMapUv:me&&f(_.aoMap.channel),lightMapUv:ae&&f(_.lightMap.channel),bumpMapUv:Re&&f(_.bumpMap.channel),normalMapUv:de&&f(_.normalMap.channel),displacementMapUv:li&&f(_.displacementMap.channel),emissiveMapUv:Ve&&f(_.emissiveMap.channel),metalnessMapUv:kn&&f(_.metalnessMap.channel),roughnessMapUv:zn&&f(_.roughnessMap.channel),anisotropyMapUv:Ht&&f(_.anisotropyMap.channel),clearcoatMapUv:R&&f(_.clearcoatMap.channel),clearcoatNormalMapUv:S&&f(_.clearcoatNormalMap.channel),clearcoatRoughnessMapUv:W&&f(_.clearcoatRoughnessMap.channel),diffuseRoughnessMapUv:st&&f(_.diffuseRoughnessMap.channel),iridescenceMapUv:nt&&f(_.iridescenceMap.channel),iridescenceThicknessMapUv:lt&&f(_.iridescenceThicknessMap.channel),sheenColorMapUv:pt&&f(_.sheenColorMap.channel),sheenRoughnessMapUv:j&&f(_.sheenRoughnessMap.channel),specularMapUv:tt&&f(_.specularMap.channel),specularColorMapUv:ut&&f(_.specularColorMap.channel),specularIntensityMapUv:N&&f(_.specularIntensityMap.channel),transmissionMapUv:et&&f(_.transmissionMap.channel),thicknessMapUv:J&&f(_.thicknessMap.channel),alphaMapUv:at&&f(_.alphaMap.channel),vertexTangents:!!A.attributes.tangent&&(de||Hn),vertexNormals:!!A.attributes.normal,vertexColors:_.vertexColors,vertexAlphas:_.vertexColors===!0&&!!A.attributes.color&&A.attributes.color.itemSize===4,pointsUvs:L.isPoints===!0&&!!A.attributes.uv&&(bt||at),fog:!!I,useFog:_.fog===!0,fogExp2:!!I&&I.isFogExp2,flatShading:_.wireframe===!1&&(_.flatShading===!0||A.attributes.normal===void 0&&de===!1&&(_.isMeshLambertMaterial||_.isMeshPhongMaterial||_.isMeshStandardMaterial||_.isMeshPhysicalMaterial)),sizeAttenuation:_.sizeAttenuation===!0,logarithmicDepthBuffer:d,reversedDepthBuffer:ot,skinning:L.isSkinnedMesh===!0,hasPositionAttribute:A.attributes.position!==void 0,morphTargets:A.morphAttributes.position!==void 0,morphNormals:A.morphAttributes.normal!==void 0,morphColors:A.morphAttributes.color!==void 0,morphTargetsCount:Z,morphTextureStride:ct,numSunLights:b.sun.length,numDirLights:b.directional.length,numPointLights:b.point.length,numSpotLights:b.spot.length,numSpotLightMaps:b.spotLightMap.length,numRectAreaLights:b.rectArea.length,numHemiLights:b.hemi.length,numSunLightShadows:b.sunShadowMap.length,numDirLightShadows:b.directionalShadowMap.length,numPointLightShadows:b.pointShadowMap.length,numSpotLightShadows:b.spotShadowMap.length,numSpotLightShadowsWithMaps:b.numSpotLightShadowsWithMaps,numLightProbes:b.numLightProbes,numLightProbeGrids:D.filter(yt=>yt.texture!==null).length,numClippingPlanes:r.numPlanes,numClipIntersection:r.numIntersection,dithering:_.dithering,shadowMapEnabled:i.shadowMap.enabled&&P.length>0,shadowMapType:i.shadowMap.type,toneMapping:rt,decodeVideoTexture:bt&&_.map.isVideoTexture===!0&&Yt.getTransfer(_.map.colorSpace)===oe,decodeVideoTextureEmissive:Ve&&_.emissiveMap.isVideoTexture===!0&&Yt.getTransfer(_.emissiveMap.colorSpace)===oe,premultipliedAlpha:_.premultipliedAlpha,doubleSided:_.side===Zn,flipSided:_.side===vn,useDepthPacking:_.depthPacking>=0,depthPacking:_.depthPacking||0,index0AttributeName:_.index0AttributeName,extensionClipCullDistance:Xt&&_.extensions.clipCullDistance===!0&&e.has("WEBGL_clip_cull_distance"),extensionMultiDraw:(Xt&&_.extensions.multiDraw===!0||re)&&e.has("WEBGL_multi_draw"),rendererExtensionParallelShaderCompile:e.has("KHR_parallel_shader_compile"),customProgramCacheKey:_.customProgramCacheKey()};return Wt.vertexUv1s=c.has(1),Wt.vertexUv2s=c.has(2),Wt.vertexUv3s=c.has(3),c.clear(),Wt}function y(_){let b=[];if(_.shaderID?b.push(_.shaderID):(b.push(_.customVertexShaderID),b.push(_.customFragmentShaderID)),_.defines!==void 0)for(let P in _.defines)b.push(P),b.push(_.defines[P]);return _.isRawShaderMaterial===!1&&(p(b,_),g(b,_),b.push(i.outputColorSpace)),b.push(_.customProgramCacheKey),b.join()}function p(_,b){_.push(b.precision),_.push(b.outputColorSpace),_.push(b.envMapMode),_.push(b.envMapPMREM),_.push(b.envMapMaxLod),_.push(b.envMapSize),_.push(b.mapUv),_.push(b.alphaMapUv),_.push(b.lightMapUv),_.push(b.aoMapUv),_.push(b.bumpMapUv),_.push(b.normalMapUv),_.push(b.displacementMapUv),_.push(b.emissiveMapUv),_.push(b.metalnessMapUv),_.push(b.roughnessMapUv),_.push(b.anisotropyMapUv),_.push(b.clearcoatMapUv),_.push(b.clearcoatNormalMapUv),_.push(b.clearcoatRoughnessMapUv),_.push(b.diffuseRoughnessMapUv),_.push(b.iridescenceMapUv),_.push(b.iridescenceThicknessMapUv),_.push(b.sheenColorMapUv),_.push(b.sheenRoughnessMapUv),_.push(b.specularMapUv),_.push(b.specularColorMapUv),_.push(b.specularIntensityMapUv),_.push(b.transmissionMapUv),_.push(b.thicknessMapUv),_.push(b.combine),_.push(b.fogExp2),_.push(b.sizeAttenuation),_.push(b.morphTargetsCount),_.push(b.numSunLights),_.push(b.numDirLights),_.push(b.numPointLights),_.push(b.numSpotLights),_.push(b.numSpotLightMaps),_.push(b.numHemiLights),_.push(b.numRectAreaLights),_.push(b.numSunLightShadows),_.push(b.numDirLightShadows),_.push(b.numPointLightShadows),_.push(b.numSpotLightShadows),_.push(b.numSpotLightShadowsWithMaps),_.push(b.numLightProbes),_.push(b.numLightProbeGrids),_.push(b.shadowMapType),_.push(b.toneMapping),_.push(b.numClippingPlanes),_.push(b.numClipIntersection),_.push(b.depthPacking)}function g(_,b){o.disableAll(),b.instancing&&o.enable(0),b.instancingColor&&o.enable(1),b.instancingMorph&&o.enable(2),b.matcap&&o.enable(3),b.envMap&&o.enable(4),b.normalMapObjectSpace&&o.enable(5),b.normalMapTangentSpace&&o.enable(6),b.clearcoat&&o.enable(7),b.iridescence&&o.enable(8),b.alphaTest&&o.enable(9),b.vertexColors&&o.enable(10),b.vertexAlphas&&o.enable(11),b.vertexUv1s&&o.enable(12),b.vertexUv2s&&o.enable(13),b.vertexUv3s&&o.enable(14),b.vertexTangents&&o.enable(15),b.anisotropy&&o.enable(16),b.alphaHash&&o.enable(17),b.batching&&o.enable(18),b.dispersion&&o.enable(19),b.retroreflection&&o.enable(24),b.diffuseRoughness&&o.enable(25),b.batchingColor&&o.enable(20),b.gradientMap&&o.enable(21),b.packedNormalMap&&o.enable(22),b.vertexNormals&&o.enable(23),_.push(o.mask),o.disableAll(),b.fog&&o.enable(0),b.useFog&&o.enable(1),b.flatShading&&o.enable(2),b.logarithmicDepthBuffer&&o.enable(3),b.reversedDepthBuffer&&o.enable(4),b.skinning&&o.enable(5),b.morphTargets&&o.enable(6),b.morphNormals&&o.enable(7),b.morphColors&&o.enable(8),b.premultipliedAlpha&&o.enable(9),b.shadowMapEnabled&&o.enable(10),b.doubleSided&&o.enable(11),b.flipSided&&o.enable(12),b.useDepthPacking&&o.enable(13),b.dithering&&o.enable(14),b.transmission&&o.enable(15),b.sheen&&o.enable(16),b.opaque&&o.enable(17),b.pointsUvs&&o.enable(18),b.decodeVideoTexture&&o.enable(19),b.decodeVideoTextureEmissive&&o.enable(20),b.alphaToCoverage&&o.enable(21),b.numLightProbeGrids>0&&o.enable(22),b.hasPositionAttribute&&o.enable(23),_.push(o.mask)}function x(_){let b=u[_.type],P;if(b){let C=Mi[b];P=Up.clone(C.uniforms)}else P=_.uniforms;return P}function M(_,b){let P=h.get(b);return P!==void 0?++P.usedTimes:(P=new _M(i,b,_,s),l.push(P),h.set(b,P)),P}function v(_){if(--_.usedTimes===0){let b=l.indexOf(_);l[b]=l[l.length-1],l.pop(),h.delete(_.cacheKey),_.destroy()}}function E(_){a.remove(_)}function w(){a.dispose()}return{getParameters:m,getProgramCacheKey:y,getUniforms:x,acquireProgram:M,releaseProgram:v,releaseShaderCache:E,programs:l,dispose:w}}function bM(){let i=new WeakMap;function t(o){return i.has(o)}function e(o){let a=i.get(o);return a===void 0&&(a={},i.set(o,a)),a}function n(o){i.delete(o)}function s(o,a,c){i.get(o)[a]=c}function r(){i=new WeakMap}return{has:t,get:e,remove:n,update:s,dispose:r}}function SM(i,t){return i.groupOrder!==t.groupOrder?i.groupOrder-t.groupOrder:i.renderOrder!==t.renderOrder?i.renderOrder-t.renderOrder:i.material.id!==t.material.id?i.material.id-t.material.id:i.materialVariant!==t.materialVariant?i.materialVariant-t.materialVariant:i.z!==t.z?i.z-t.z:i.id-t.id}function nm(i,t){return i.groupOrder!==t.groupOrder?i.groupOrder-t.groupOrder:i.renderOrder!==t.renderOrder?i.renderOrder-t.renderOrder:i.z!==t.z?t.z-i.z:i.id-t.id}function im(){let i=[],t=0,e=[],n=[],s=[];function r(){t=0,e.length=0,n.length=0,s.length=0}function o(u){let f=0;return u.isInstancedMesh&&(f+=2),u.isSkinnedMesh&&(f+=1),f}function a(u,f,m,y,p,g){let x=i[t];return x===void 0?(x={id:u.id,object:u,geometry:f,material:m,materialVariant:o(u),groupOrder:y,renderOrder:u.renderOrder,z:p,group:g},i[t]=x):(x.id=u.id,x.object=u,x.geometry=f,x.material=m,x.materialVariant=o(u),x.groupOrder=y,x.renderOrder=u.renderOrder,x.z=p,x.group=g),t++,x}function c(u,f,m,y,p,g,x){x.reversedDepth===!0&&(p=-p);let M=a(u,f,m,y,p,g);m.transmission>0?n.push(M):m.transparent===!0?s.push(M):e.push(M)}function l(u,f,m,y,p,g){let x=a(u,f,m,y,p,g);m.transmission>0?n.unshift(x):m.transparent===!0?s.unshift(x):e.unshift(x)}function h(u,f){e.length>1&&e.sort(u||SM),n.length>1&&n.sort(f||nm),s.length>1&&s.sort(f||nm)}function d(){for(let u=t,f=i.length;u<f;u++){let m=i[u];if(m.id===null)break;m.id=null,m.object=null,m.geometry=null,m.material=null,m.group=null}}return{opaque:e,transmissive:n,transparent:s,init:r,push:c,unshift:l,finish:d,sort:h}}function TM(){let i=new WeakMap;function t(n,s){let r=i.get(n),o;return r===void 0?(o=new im,i.set(n,[o])):s>=r.length?(o=new im,r.push(o)):o=r[s],o}function e(){i=new WeakMap}return{get:t,dispose:e}}function wM(){let i={};return{get:function(t){if(i[t.id]!==void 0)return i[t.id];let e;switch(t.type){case"SunLight":case"DirectionalLight":e={direction:new H,color:new Ft};break;case"SpotLight":e={position:new H,direction:new H,color:new Ft,distance:0,coneCos:0,penumbraCos:0,decay:0};break;case"PointLight":e={position:new H,color:new Ft,distance:0,decay:0};break;case"HemisphereLight":e={direction:new H,skyColor:new Ft,groundColor:new Ft};break;case"RectAreaLight":e={color:new Ft,position:new H,halfWidth:new H,halfHeight:new H};break}return i[t.id]=e,e}}}function EM(){let i={};return{get:function(t){if(i[t.id]!==void 0)return i[t.id];let e;switch(t.type){case"SunLight":case"DirectionalLight":e={shadowIntensity:1,shadowBias:0,shadowNormalBias:0,shadowRadius:1,shadowMapSize:new Kt};break;case"SpotLight":e={shadowIntensity:1,shadowBias:0,shadowNormalBias:0,shadowRadius:1,shadowMapSize:new Kt};break;case"PointLight":e={shadowIntensity:1,shadowBias:0,shadowNormalBias:0,shadowRadius:1,shadowMapSize:new Kt,shadowCameraNear:1,shadowCameraFar:1e3};break}return i[t.id]=e,e}}}function RM(i,t){return(t.castShadow?2:0)-(i.castShadow?2:0)+(t.map?1:0)-(i.map?1:0)}function CM(i){let t=new wM,e=EM(),n={version:0,hash:{sunLength:-1,directionalLength:-1,pointLength:-1,spotLength:-1,rectAreaLength:-1,hemiLength:-1,numSunShadows:-1,numDirectionalShadows:-1,numPointShadows:-1,numSpotShadows:-1,numSpotMaps:-1,numLightProbes:-1},ambient:[0,0,0],probe:[],sun:[],sunShadow:[],sunShadowMap:[],sunShadowMatrix:[],sunShadowCascade:[],directional:[],directionalShadow:[],directionalShadowMap:[],directionalShadowMatrix:[],spot:[],spotLightMap:[],spotShadow:[],spotShadowMap:[],spotLightMatrix:[],rectArea:[],rectAreaLTC1:null,rectAreaLTC2:null,point:[],pointShadow:[],pointShadowMap:[],pointShadowMatrix:[],hemi:[],numSpotLightShadowsWithMaps:0,numLightProbes:0};for(let l=0;l<9;l++)n.probe.push(new H);let s=new H,r=new Bt,o=new Bt;function a(l){let h=0,d=0,u=0;for(let D=0;D<9;D++)n.probe[D].set(0,0,0);let f=0,m=0,y=0,p=0,g=0,x=0,M=0,v=0,E=0,w=0,_=0,b=0,P=0,C=0;l.sort(RM);for(let D=0,I=l.length;D<I;D++){let A=l[D],U=A.color,O=A.intensity,B=A.distance,$=null;if(A.shadow&&A.shadow.map&&(A.shadow.map.texture.format===us?$=A.shadow.map.texture:$=A.shadow.map.depthTexture||A.shadow.map.texture),A.isAmbientLight)h+=U.r*O,d+=U.g*O,u+=U.b*O;else if(A.isLightProbe){for(let z=0;z<9;z++)n.probe[z].addScaledVector(A.sh.coefficients[z],O);C++}else if(A.isSunLight){let z=t.get(A);if(z.color.copy(A.color).multiplyScalar(A.intensity),A.castShadow){let V=A.shadow,Z=e.get(A);Z.shadowIntensity=V.intensity,Z.shadowBias=V.bias,Z.shadowNormalBias=V.normalBias,Z.shadowRadius=V.radius,Z.shadowMapSize.copy(V.mapSize).multiply(V.getFrameExtents()),n.sunShadow[m]=Z,n.sunShadowMap[m]=$;let ct=V.getViewportCount();for(let Tt=0;Tt<ct;Tt++)n.sunShadowMatrix[y+Tt]=V.getMatrix(Tt),n.sunShadowCascade[y+Tt]=V._cascadeData[Tt];y+=ct,m++}n.sun[f]=z,f++}else if(A.isDirectionalLight){let z=t.get(A);if(z.color.copy(A.color).multiplyScalar(A.intensity),A.castShadow){let V=A.shadow,Z=e.get(A);Z.shadowIntensity=V.intensity,Z.shadowBias=V.bias,Z.shadowNormalBias=V.normalBias,Z.shadowRadius=V.radius,Z.shadowMapSize=V.mapSize,n.directionalShadow[p]=Z,n.directionalShadowMap[p]=$,n.directionalShadowMatrix[p]=A.shadow.matrix,E++}n.directional[p]=z,p++}else if(A.isSpotLight){let z=t.get(A);z.position.setFromMatrixPosition(A.matrixWorld),z.color.copy(U).multiplyScalar(O),z.distance=B,z.coneCos=Math.cos(A.angle),z.penumbraCos=Math.cos(A.angle*(1-A.penumbra)),z.decay=A.decay,n.spot[x]=z;let V=A.shadow;if(A.map&&(n.spotLightMap[b]=A.map,b++,V.updateMatrices(A),A.castShadow&&P++),n.spotLightMatrix[x]=V.matrix,A.castShadow){let Z=e.get(A);Z.shadowIntensity=V.intensity,Z.shadowBias=V.bias,Z.shadowNormalBias=V.normalBias,Z.shadowRadius=V.radius,Z.shadowMapSize=V.mapSize,n.spotShadow[x]=Z,n.spotShadowMap[x]=$,_++}x++}else if(A.isRectAreaLight){let z=t.get(A);z.color.copy(U).multiplyScalar(O),z.halfWidth.set(A.width*.5,0,0),z.halfHeight.set(0,A.height*.5,0),n.rectArea[M]=z,M++}else if(A.isPointLight){let z=t.get(A);if(z.color.copy(A.color).multiplyScalar(A.intensity),z.distance=A.distance,z.decay=A.decay,A.castShadow){let V=A.shadow,Z=e.get(A);Z.shadowIntensity=V.intensity,Z.shadowBias=V.bias,Z.shadowNormalBias=V.normalBias,Z.shadowRadius=V.radius,Z.shadowMapSize=V.mapSize,Z.shadowCameraNear=V.camera.near,Z.shadowCameraFar=V.camera.far,n.pointShadow[g]=Z,n.pointShadowMap[g]=$,n.pointShadowMatrix[g]=A.shadow.matrix,w++}n.point[g]=z,g++}else if(A.isHemisphereLight){let z=t.get(A);z.skyColor.copy(A.color).multiplyScalar(O),z.groundColor.copy(A.groundColor).multiplyScalar(O),n.hemi[v]=z,v++}}M>0&&(i.has("OES_texture_float_linear")===!0?(n.rectAreaLTC1=vt.LTC_FLOAT_1,n.rectAreaLTC2=vt.LTC_FLOAT_2):(n.rectAreaLTC1=vt.LTC_HALF_1,n.rectAreaLTC2=vt.LTC_HALF_2)),n.ambient[0]=h,n.ambient[1]=d,n.ambient[2]=u;let L=n.hash;(L.sunLength!==f||L.directionalLength!==p||L.pointLength!==g||L.spotLength!==x||L.rectAreaLength!==M||L.hemiLength!==v||L.numSunShadows!==m||L.numDirectionalShadows!==E||L.numPointShadows!==w||L.numSpotShadows!==_||L.numSpotMaps!==b||L.numLightProbes!==C)&&(n.sun.length=f,n.directional.length=p,n.spot.length=x,n.rectArea.length=M,n.point.length=g,n.hemi.length=v,n.sunShadow.length=m,n.sunShadowMap.length=m,n.sunShadowMatrix.length=y,n.sunShadowCascade.length=y,n.directionalShadow.length=E,n.directionalShadowMap.length=E,n.directionalShadowMatrix.length=E,n.pointShadow.length=w,n.pointShadowMap.length=w,n.pointShadowMatrix.length=w,n.spotShadow.length=_,n.spotShadowMap.length=_,n.spotLightMatrix.length=_+b-P,n.spotLightMap.length=b,n.numSpotLightShadowsWithMaps=P,n.numLightProbes=C,L.sunLength=f,L.directionalLength=p,L.pointLength=g,L.spotLength=x,L.rectAreaLength=M,L.hemiLength=v,L.numSunShadows=m,L.numDirectionalShadows=E,L.numPointShadows=w,L.numSpotShadows=_,L.numSpotMaps=b,L.numLightProbes=C,n.version=AM++)}function c(l,h){let d=0,u=0,f=0,m=0,y=0,p=0,g=h.matrixWorldInverse;for(let x=0,M=l.length;x<M;x++){let v=l[x];if(v.isSunLight){let E=n.sun[d];E.direction.setFromMatrixPosition(v.matrixWorld),E.direction.transformDirection(g),d++}else if(v.isDirectionalLight){let E=n.directional[u];E.direction.setFromMatrixPosition(v.matrixWorld),s.setFromMatrixPosition(v.target.matrixWorld),E.direction.sub(s),E.direction.transformDirection(g),u++}else if(v.isSpotLight){let E=n.spot[m];E.position.setFromMatrixPosition(v.matrixWorld),E.position.applyMatrix4(g),E.direction.setFromMatrixPosition(v.matrixWorld),s.setFromMatrixPosition(v.target.matrixWorld),E.direction.sub(s),E.direction.transformDirection(g),m++}else if(v.isRectAreaLight){let E=n.rectArea[y];E.position.setFromMatrixPosition(v.matrixWorld),E.position.applyMatrix4(g),o.identity(),r.copy(v.matrixWorld),r.premultiply(g),o.extractRotation(r),E.halfWidth.set(v.width*.5,0,0),E.halfHeight.set(0,v.height*.5,0),E.halfWidth.applyMatrix4(o),E.halfHeight.applyMatrix4(o),y++}else if(v.isPointLight){let E=n.point[f];E.position.setFromMatrixPosition(v.matrixWorld),E.position.applyMatrix4(g),f++}else if(v.isHemisphereLight){let E=n.hemi[p];E.direction.setFromMatrixPosition(v.matrixWorld),E.direction.transformDirection(g),p++}}}return{setup:a,setupView:c,state:n}}function sm(i){let t=new CM(i),e=[],n=[],s=[];function r(d){h.camera=d,e.length=0,n.length=0,s.length=0}function o(d){d.isLightProbeGrid?s.push(d):e.push(d)}function a(d){n.push(d)}function c(){t.setup(e),s.sort((d,u)=>d.priority-u.priority||d.id-u.id)}function l(d){t.setupView(e,d)}let h={lightsArray:e,shadowsArray:n,lightProbeGridArray:s,camera:null,lights:t,transmissionRenderTarget:{},textureUnits:0};return{init:r,state:h,setupLights:c,setupLightsView:l,pushLight:o,pushShadow:a}}function PM(i){let t=new WeakMap;function e(s,r=0){let o=t.get(s),a;return o===void 0?(a=new sm(i),t.set(s,[a])):r>=o.length?(a=new sm(i),o.push(a)):a=o[r],a}function n(){t=new WeakMap}return{get:e,dispose:n}}function FM(i,t,e){let n=new cs,s=new Kt,r=new Kt,o=new le,a=new xc,c=new _c,l={},h=e.maxTextureSize,d={[Kn]:vn,[vn]:Kn,[Zn]:Zn},u=new mi({defines:{VSM_SAMPLES:8},uniforms:{shadow_pass:{value:null},resolution:{value:new Kt},radius:{value:4}},vertexShader:IM,fragmentShader:LM}),f=u.clone();f.defines.HORIZONTAL_PASS=1;let m=new An;m.setAttribute("position",new Qe(new Float32Array([-1,-1,.5,3,-1,.5,-1,3,.5]),3));let y=new _n(m,u),p=this;this.enabled=!1,this.autoUpdate=!0,this.needsUpdate=!1,this.type=zo;let g=this.type;this.render=function(w,_,b){if(p.enabled===!1||p.autoUpdate===!1&&p.needsUpdate===!1||w.length===0)return;this.type===tp&&(Pt("WebGLShadowMap: PCFSoftShadowMap has been removed. Using PCFShadowMap instead."),this.type=zo);let P=i.getRenderTarget(),C=i.getActiveCubeFace(),L=i.getActiveMipmapLevel(),D=i.state;D.setBlending(Fs),D.buffers.depth.getReversed()===!0?D.buffers.color.setClear(0,0,0,0):D.buffers.color.setClear(1,1,1,1),D.buffers.depth.setTest(!0),D.setScissorTest(!1);let I=g!==this.type;I&&_.traverse(function(A){A.material&&(Array.isArray(A.material)?A.material.forEach(U=>U.needsUpdate=!0):A.material.needsUpdate=!0)});for(let A=0,U=w.length;A<U;A++){let O=w[A],B=O.shadow;if(B===void 0){Pt("WebGLShadowMap:",O,"has no shadow.");continue}if(B.autoUpdate===!1&&B.needsUpdate===!1)continue;s.copy(B.mapSize);let $=B.getFrameExtents();s.multiply($),r.copy(B.mapSize),(s.x>h||s.y>h)&&(s.x>h&&(r.x=Math.floor(h/$.x),s.x=r.x*$.x,B.mapSize.x=r.x),s.y>h&&(r.y=Math.floor(h/$.y),s.y=r.y*$.y,B.mapSize.y=r.y));let z=i.state.buffers.depth.getReversed();if(B.camera._reversedDepth=z,B.map===null||I===!0){if(B.map!==null&&(B.map.depthTexture!==null&&(B.map.depthTexture.dispose(),B.map.depthTexture=null),B.map.dispose()),this.type===Lr){if(O.isPointLight){Pt("WebGLShadowMap: VSM shadow maps are not supported for PointLights. Use PCF or BasicShadowMap instead.");continue}B.map=new On(s.x,s.y,{format:us,type:ci,minFilter:ke,magFilter:ke,generateMipmaps:!1}),B.map.texture.name=O.name+".shadowMap",B.map.depthTexture=new Ui(s.x,s.y,Bn),B.map.depthTexture.name=O.name+".shadowMapDepth",B.map.depthTexture.format=Di,B.map.depthTexture.compareFunction=null,B.map.depthTexture.minFilter=Le,B.map.depthTexture.magFilter=Le}else O.isPointLight?(B.map=new Jo(s.x),B.map.depthTexture=new Co(s.x,ai)):(B.map=new On(s.x,s.y),B.map.depthTexture=new Ui(s.x,s.y,ai)),B.map.depthTexture.name=O.name+".shadowMap",B.map.depthTexture.format=Di,this.type===zo?(B.map.depthTexture.compareFunction=z?hu:lu,B.map.depthTexture.minFilter=ke,B.map.depthTexture.magFilter=ke):(B.map.depthTexture.compareFunction=null,B.map.depthTexture.minFilter=Le,B.map.depthTexture.magFilter=Le);B.camera.updateProjectionMatrix()}B.map.isWebGLCubeRenderTarget!==!0&&(B.map.width!==s.x||B.map.height!==s.y)&&B.map.setSize(s.x,s.y);let V=B.map.isWebGLCubeRenderTarget?6:B.getViewportCount();O.isPointLight!==!0&&B.updateMatrices(O,b);let Z=(B.camera.layers.mask&4294967294)!==0?B.camera.layers:b.layers;for(let ct=0;ct<V;ct++){let Tt=B.getCamera(ct);if(O.isPointLight){let Y=B.camera,Q=B.matrix,it=O.distance||Y.far;it!==Y.far&&(Y.far=it,Y.updateProjectionMatrix()),Zo.setFromMatrixPosition(O.matrixWorld),Y.position.copy(Zo),Cu.copy(Y.position),Cu.add(DM[ct]),Y.up.copy(NM[ct]),Y.lookAt(Cu),Y.updateMatrixWorld(),Q.makeTranslation(-Zo.x,-Zo.y,-Zo.z),rm.multiplyMatrices(Y.projectionMatrix,Y.matrixWorldInverse),B._frustum.setFromProjectionMatrix(rm,Y.coordinateSystem,Y.reversedDepth)}if(B.map.isWebGLCubeRenderTarget)i.setRenderTarget(B.map,ct),i.clear();else{ct===0&&(i.setRenderTarget(B.map),i.clear());let Y=B.getViewport(ct);o.set(r.x*Y.x,r.y*Y.y,r.x*Y.z,r.y*Y.w),D.viewport(o)}n=B.getFrustum(ct),v(_,b,Tt,O,Z,this.type)}B.isPointLightShadow!==!0&&this.type===Lr&&x(B,b),B.needsUpdate=!1}g=this.type,p.needsUpdate=!1,i.setRenderTarget(P,C,L)};function x(w,_){let b=t.update(y);u.defines.VSM_SAMPLES!==w.blurSamples&&(u.defines.VSM_SAMPLES=w.blurSamples,f.defines.VSM_SAMPLES=w.blurSamples,u.needsUpdate=!0,f.needsUpdate=!0),w.mapPass===null?w.mapPass=new On(s.x,s.y,{format:us,type:ci}):(w.mapPass.width!==w.map.width||w.mapPass.height!==w.map.height)&&w.mapPass.setSize(w.map.width,w.map.height),u.uniforms.shadow_pass.value=w.map.depthTexture,u.uniforms.resolution.value.set(w.map.width,w.map.height),u.uniforms.radius.value=w.radius,i.setRenderTarget(w.mapPass),i.clear(),i.renderBufferDirect(_,null,b,u,y,null),f.uniforms.shadow_pass.value=w.mapPass.texture,f.uniforms.resolution.value.set(w.map.width,w.map.height),f.uniforms.radius.value=w.radius,i.setRenderTarget(w.map),i.clear(),i.renderBufferDirect(_,null,b,f,y,null)}function M(w,_,b,P){let C=null,L=b.isPointLight===!0?w.customDistanceMaterial:w.customDepthMaterial;if(L!==void 0)C=L;else if(C=b.isPointLight===!0?c:a,i.localClippingEnabled&&_.clipShadows===!0&&Array.isArray(_.clippingPlanes)&&_.clippingPlanes.length!==0||_.displacementMap&&_.displacementScale!==0||_.alphaMap&&_.alphaTest>0||_.map&&_.alphaTest>0||_.alphaToCoverage===!0){let D=C.uuid,I=_.uuid,A=l[D];A===void 0&&(A={},l[D]=A);let U=A[I];U===void 0&&(U=C.clone(),A[I]=U,_.addEventListener("dispose",E)),C=U}if(C.visible=_.visible,C.wireframe=_.wireframe,P===Lr?C.side=_.shadowSide!==null?_.shadowSide:_.side:C.side=_.shadowSide!==null?_.shadowSide:d[_.side],C.alphaMap=_.alphaMap,C.alphaTest=_.alphaToCoverage===!0?.5:_.alphaTest,C.map=_.map,C.clipShadows=_.clipShadows,C.clippingPlanes=_.clippingPlanes,C.clipIntersection=_.clipIntersection,C.displacementMap=_.displacementMap,C.displacementScale=_.displacementScale,C.displacementBias=_.displacementBias,C.wireframeLinewidth=_.wireframeLinewidth,C.linewidth=_.linewidth,b.isPointLight===!0&&C.isMeshDistanceMaterial===!0){let D=i.properties.get(C);D.light=b}return C}function v(w,_,b,P,C,L){if(w.visible===!1)return;if(w.layers.test(C)&&(w.isMesh||w.isLine||w.isPoints)&&(w.castShadow||w.receiveShadow&&L===Lr)&&(!w.frustumCulled||w.intersectsFrustum(n))){w.modelViewMatrix.multiplyMatrices(b.matrixWorldInverse,w.matrixWorld);let A=t.update(w),U=w.material;if(Array.isArray(U)){let O=A.groups;for(let B=0,$=O.length;B<$;B++){let z=O[B],V=U[z.materialIndex];if(V&&V.visible){let Z=M(w,V,P,L);w.onBeforeShadow(i,w,_,b,A,Z,z),i.renderBufferDirect(b,null,A,Z,w,z),w.onAfterShadow(i,w,_,b,A,Z,z)}}}else if(U.visible){let O=M(w,U,P,L);w.onBeforeShadow(i,w,_,b,A,O,null),i.renderBufferDirect(b,null,A,O,w,null),w.onAfterShadow(i,w,_,b,A,O,null)}}let I=w.children;for(let A=0,U=I.length;A<U;A++)v(I[A],_,b,P,C,L)}function E(w){w.target.removeEventListener("dispose",E);for(let b in l){let P=l[b],C=w.target.uuid;C in P&&(P[C].dispose(),delete P[C])}}}function UM(i,t){function e(){let N=!1,et=new le,J=null,dt=new le(0,0,0,0);return{setMask:function(at){J!==at&&!N&&(i.colorMask(at,at,at,at),J=at)},setLocked:function(at){N=at},setClear:function(at,ht,It,Xt,rt){rt===!0&&(at*=Xt,ht*=Xt,It*=Xt),et.set(at,ht,It,Xt),dt.equals(et)===!1&&(i.clearColor(at,ht,It,Xt),dt.copy(et))},reset:function(){N=!1,J=null,dt.set(-1,0,0,0)}}}function n(){let N=!1,et=!1,J=null,dt=null,at=null;return{setReversed:function(ht){if(et!==ht){let It=t.get("EXT_clip_control");ht?It.clipControlEXT(It.LOWER_LEFT_EXT,It.ZERO_TO_ONE_EXT):It.clipControlEXT(It.LOWER_LEFT_EXT,It.NEGATIVE_ONE_TO_ONE_EXT),et=ht;let Xt=at;at=null,this.setClear(Xt)}},getReversed:function(){return et},setTest:function(ht){ht?ot(i.DEPTH_TEST):Lt(i.DEPTH_TEST)},setMask:function(ht){J!==ht&&!N&&(i.depthMask(ht),J=ht)},setFunc:function(ht){if(et&&(ht=Np[ht]),dt!==ht){switch(ht){case ic:i.depthFunc(i.NEVER);break;case sc:i.depthFunc(i.ALWAYS);break;case rc:i.depthFunc(i.LESS);break;case mr:i.depthFunc(i.LEQUAL);break;case oc:i.depthFunc(i.EQUAL);break;case ac:i.depthFunc(i.GEQUAL);break;case cc:i.depthFunc(i.GREATER);break;case lc:i.depthFunc(i.NOTEQUAL);break;default:i.depthFunc(i.LEQUAL)}dt=ht}},setLocked:function(ht){N=ht},setClear:function(ht){at!==ht&&(at=ht,et&&(ht=1-ht),i.clearDepth(ht))},reset:function(){N=!1,J=null,dt=null,at=null,et=!1}}}function s(){let N=!1,et=null,J=null,dt=null,at=null,ht=null,It=null,Xt=null,rt=null;return{setTest:function(Dt){N||(Dt?ot(i.STENCIL_TEST):Lt(i.STENCIL_TEST))},setMask:function(Dt){et!==Dt&&!N&&(i.stencilMask(Dt),et=Dt)},setFunc:function(Dt,Wt,yt){(J!==Dt||dt!==Wt||at!==yt)&&(i.stencilFunc(Dt,Wt,yt),J=Dt,dt=Wt,at=yt)},setOp:function(Dt,Wt,yt){(ht!==Dt||It!==Wt||Xt!==yt)&&(i.stencilOp(Dt,Wt,yt),ht=Dt,It=Wt,Xt=yt)},setLocked:function(Dt){N=Dt},setClear:function(Dt){rt!==Dt&&(i.clearStencil(Dt),rt=Dt)},reset:function(){N=!1,et=null,J=null,dt=null,at=null,ht=null,It=null,Xt=null,rt=null}}}let r=new e,o=new n,a=new s,c={},l=new WeakMap,h={},d={},u={},f=new WeakMap,m=[],y=null,p=!1,g=null,x=null,M=null,v=null,E=null,w=null,_=null,b=new Ft(0,0,0),P=0,C=!1,L=null,D=null,I=null,A=null,U=null,O=i.getParameter(i.MAX_COMBINED_TEXTURE_IMAGE_UNITS),B=!1,$=0,z=i.getParameter(i.VERSION);z.indexOf("WebGL")!==-1?($=parseFloat(/^WebGL (\d)/.exec(z)[1]),B=$>=1):z.indexOf("OpenGL ES")!==-1&&($=parseFloat(/^OpenGL ES (\d)/.exec(z)[1]),B=$>=2);let V=null,Z={},ct=i.getParameter(i.SCISSOR_BOX),Tt=i.getParameter(i.VIEWPORT),Y=new le().fromArray(ct),Q=new le().fromArray(Tt);function it(N,et,J,dt){let at=new Uint8Array(4),ht=i.createTexture();i.bindTexture(N,ht),i.texParameteri(N,i.TEXTURE_MIN_FILTER,i.NEAREST),i.texParameteri(N,i.TEXTURE_MAG_FILTER,i.NEAREST);for(let It=0;It<J;It++)N===i.TEXTURE_3D||N===i.TEXTURE_2D_ARRAY?i.texImage3D(et,0,i.RGBA,1,1,dt,0,i.RGBA,i.UNSIGNED_BYTE,at):i.texImage2D(et+It,0,i.RGBA,1,1,0,i.RGBA,i.UNSIGNED_BYTE,at);return ht}let gt={};gt[i.TEXTURE_2D]=it(i.TEXTURE_2D,i.TEXTURE_2D,1),gt[i.TEXTURE_CUBE_MAP]=it(i.TEXTURE_CUBE_MAP,i.TEXTURE_CUBE_MAP_POSITIVE_X,6),gt[i.TEXTURE_2D_ARRAY]=it(i.TEXTURE_2D_ARRAY,i.TEXTURE_2D_ARRAY,1,1),gt[i.TEXTURE_3D]=it(i.TEXTURE_3D,i.TEXTURE_3D,1,1),r.setClear(0,0,0,1),o.setClear(1),a.setClear(0),ot(i.DEPTH_TEST),o.setFunc(mr),Re(!1),de(Gh),ot(i.CULL_FACE),me(Fs);function ot(N){h[N]!==!0&&(i.enable(N),h[N]=!0)}function Lt(N){h[N]!==!1&&(i.disable(N),h[N]=!1)}function re(N,et){return u[N]!==et?(i.bindFramebuffer(N,et),u[N]=et,N===i.DRAW_FRAMEBUFFER&&(u[i.FRAMEBUFFER]=et),N===i.FRAMEBUFFER&&(u[i.DRAW_FRAMEBUFFER]=et),!0):!1}function bt(N,et){let J=m,dt=!1;if(N){J=f.get(et),J===void 0&&(J=[],f.set(et,J));let at=N.textures;if(J.length!==at.length||J[0]!==i.COLOR_ATTACHMENT0){for(let ht=0,It=at.length;ht<It;ht++)J[ht]=i.COLOR_ATTACHMENT0+ht;J.length=at.length,dt=!0}}else J[0]!==i.BACK&&(J[0]=i.BACK,dt=!0);dt&&i.drawBuffers(J)}function jt(N){return y!==N?(i.useProgram(N),y=N,!0):!1}let Qt={[Us]:i.FUNC_ADD,[np]:i.FUNC_SUBTRACT,[ip]:i.FUNC_REVERSE_SUBTRACT};Qt[sp]=i.MIN,Qt[rp]=i.MAX;let Ut={[op]:i.ZERO,[ap]:i.ONE,[cp]:i.SRC_COLOR,[qh]:i.SRC_ALPHA,[pp]:i.SRC_ALPHA_SATURATE,[dp]:i.DST_COLOR,[hp]:i.DST_ALPHA,[lp]:i.ONE_MINUS_SRC_COLOR,[Yh]:i.ONE_MINUS_SRC_ALPHA,[fp]:i.ONE_MINUS_DST_COLOR,[up]:i.ONE_MINUS_DST_ALPHA,[mp]:i.CONSTANT_COLOR,[gp]:i.ONE_MINUS_CONSTANT_COLOR,[xp]:i.CONSTANT_ALPHA,[_p]:i.ONE_MINUS_CONSTANT_ALPHA};function me(N,et,J,dt,at,ht,It,Xt,rt,Dt){if(N===Fs){p===!0&&(Lt(i.BLEND),p=!1);return}if(p===!1&&(ot(i.BLEND),p=!0),N!==ep){if(N!==g||Dt!==C){if((x!==Us||E!==Us)&&(i.blendEquation(i.FUNC_ADD),x=Us,E=Us),Dt)switch(N){case Dr:i.blendFuncSeparate(i.ONE,i.ONE_MINUS_SRC_ALPHA,i.ONE,i.ONE_MINUS_SRC_ALPHA);break;case Vh:i.blendFunc(i.ONE,i.ONE);break;case Wh:i.blendFuncSeparate(i.ZERO,i.ONE_MINUS_SRC_COLOR,i.ZERO,i.ONE);break;case Xh:i.blendFuncSeparate(i.DST_COLOR,i.ONE_MINUS_SRC_ALPHA,i.ZERO,i.ONE);break;default:Ot("WebGLState: Invalid blending: ",N);break}else switch(N){case Dr:i.blendFuncSeparate(i.SRC_ALPHA,i.ONE_MINUS_SRC_ALPHA,i.ONE,i.ONE_MINUS_SRC_ALPHA);break;case Vh:i.blendFuncSeparate(i.SRC_ALPHA,i.ONE,i.ONE,i.ONE);break;case Wh:Ot("WebGLState: SubtractiveBlending requires material.premultipliedAlpha = true");break;case Xh:Ot("WebGLState: MultiplyBlending requires material.premultipliedAlpha = true");break;default:Ot("WebGLState: Invalid blending: ",N);break}M=null,v=null,w=null,_=null,b.set(0,0,0),P=0,g=N,C=Dt}return}at=at||et,ht=ht||J,It=It||dt,(et!==x||at!==E)&&(i.blendEquationSeparate(Qt[et],Qt[at]),x=et,E=at),(J!==M||dt!==v||ht!==w||It!==_)&&(i.blendFuncSeparate(Ut[J],Ut[dt],Ut[ht],Ut[It]),M=J,v=dt,w=ht,_=It),(Xt.equals(b)===!1||rt!==P)&&(i.blendColor(Xt.r,Xt.g,Xt.b,rt),b.copy(Xt),P=rt),g=N,C=!1}function ae(N,et){N.side===Zn?Lt(i.CULL_FACE):ot(i.CULL_FACE);let J=N.side===vn;et&&(J=!J),Re(J),N.blending===Dr&&N.transparent===!1?me(Fs):me(N.blending,N.blendEquation,N.blendSrc,N.blendDst,N.blendEquationAlpha,N.blendSrcAlpha,N.blendDstAlpha,N.blendColor,N.blendAlpha,N.premultipliedAlpha),o.setFunc(N.depthFunc),o.setTest(N.depthTest),o.setMask(N.depthWrite),r.setMask(N.colorWrite);let dt=N.stencilWrite;a.setTest(dt),dt&&(a.setMask(N.stencilWriteMask),a.setFunc(N.stencilFunc,N.stencilRef,N.stencilFuncMask),a.setOp(N.stencilFail,N.stencilZFail,N.stencilZPass)),Ve(N.polygonOffset,N.polygonOffsetFactor,N.polygonOffsetUnits),N.alphaToCoverage===!0?ot(i.SAMPLE_ALPHA_TO_COVERAGE):Lt(i.SAMPLE_ALPHA_TO_COVERAGE)}function Re(N){L!==N&&(N?i.frontFace(i.CW):i.frontFace(i.CCW),L=N)}function de(N){N!==jf?(ot(i.CULL_FACE),N!==D&&(N===Gh?i.cullFace(i.BACK):N===Qf?i.cullFace(i.FRONT):i.cullFace(i.FRONT_AND_BACK))):Lt(i.CULL_FACE),D=N}function li(N){N!==I&&(B&&i.lineWidth(N),I=N)}function Ve(N,et,J){N?(ot(i.POLYGON_OFFSET_FILL),(A!==et||U!==J)&&(A=et,U=J,o.getReversed()&&(et=-et,J=-J),i.polygonOffset(et,J))):Lt(i.POLYGON_OFFSET_FILL)}function kn(N){N?ot(i.SCISSOR_TEST):Lt(i.SCISSOR_TEST)}function zn(N){N===void 0&&(N=i.TEXTURE0+O-1),V!==N&&(i.activeTexture(N),V=N)}function Hn(N,et,J){J===void 0&&(V===null?J=i.TEXTURE0+O-1:J=V);let dt=Z[J];dt===void 0&&(dt={type:void 0,texture:void 0},Z[J]=dt),(dt.type!==N||dt.texture!==et)&&(V!==J&&(i.activeTexture(J),V=J),i.bindTexture(N,et||gt[N]),dt.type=N,dt.texture=et)}function k(){let N=Z[V];N!==void 0&&N.type!==void 0&&(i.bindTexture(N.type,null),N.type=void 0,N.texture=void 0)}function Gn(){try{i.compressedTexImage2D(...arguments)}catch(N){Ot("WebGLState:",N)}}function be(){try{i.compressedTexImage3D(...arguments)}catch(N){Ot("WebGLState:",N)}}function Se(){try{i.texSubImage2D(...arguments)}catch(N){Ot("WebGLState:",N)}}function _t(){try{i.texSubImage3D(...arguments)}catch(N){Ot("WebGLState:",N)}}function Ue(){try{i.compressedTexSubImage2D(...arguments)}catch(N){Ot("WebGLState:",N)}}function Nt(){try{i.compressedTexSubImage3D(...arguments)}catch(N){Ot("WebGLState:",N)}}function Ht(){try{i.texStorage2D(...arguments)}catch(N){Ot("WebGLState:",N)}}function R(){try{i.texStorage3D(...arguments)}catch(N){Ot("WebGLState:",N)}}function S(){try{i.texImage2D(...arguments)}catch(N){Ot("WebGLState:",N)}}function W(){try{i.texImage3D(...arguments)}catch(N){Ot("WebGLState:",N)}}function st(N){return d[N]!==void 0?d[N]:i.getParameter(N)}function nt(N,et){d[N]!==et&&(i.pixelStorei(N,et),d[N]=et)}function lt(N){Y.equals(N)===!1&&(i.scissor(N.x,N.y,N.z,N.w),Y.copy(N))}function pt(N){Q.equals(N)===!1&&(i.viewport(N.x,N.y,N.z,N.w),Q.copy(N))}function j(N,et){let J=l.get(et);J===void 0&&(J=new WeakMap,l.set(et,J));let dt=J.get(N);dt===void 0&&(dt=i.getUniformBlockIndex(et,N.name),i.uniformBlockBinding(et,dt,dt),J.set(N,dt))}function tt(N,et,J){let at=l.get(et).get(N);c[at]!==J&&(i.bindBufferBase(i.UNIFORM_BUFFER,at,J),c[at]=J)}function ut(){i.disable(i.BLEND),i.disable(i.CULL_FACE),i.disable(i.DEPTH_TEST),i.disable(i.POLYGON_OFFSET_FILL),i.disable(i.SCISSOR_TEST),i.disable(i.STENCIL_TEST),i.disable(i.SAMPLE_ALPHA_TO_COVERAGE),i.blendEquation(i.FUNC_ADD),i.blendFunc(i.ONE,i.ZERO),i.blendFuncSeparate(i.ONE,i.ZERO,i.ONE,i.ZERO),i.blendColor(0,0,0,0),i.colorMask(!0,!0,!0,!0),i.clearColor(0,0,0,0),i.depthMask(!0),i.depthFunc(i.LESS),o.setReversed(!1),i.clearDepth(1),i.stencilMask(4294967295),i.stencilFunc(i.ALWAYS,0,4294967295),i.stencilOp(i.KEEP,i.KEEP,i.KEEP),i.clearStencil(0),i.cullFace(i.BACK),i.frontFace(i.CCW),i.polygonOffset(0,0),i.activeTexture(i.TEXTURE0),i.bindFramebuffer(i.FRAMEBUFFER,null),i.bindFramebuffer(i.DRAW_FRAMEBUFFER,null),i.bindFramebuffer(i.READ_FRAMEBUFFER,null),i.useProgram(null),i.lineWidth(1),i.scissor(0,0,i.canvas.width,i.canvas.height),i.viewport(0,0,i.canvas.width,i.canvas.height),i.pixelStorei(i.PACK_ALIGNMENT,4),i.pixelStorei(i.UNPACK_ALIGNMENT,4),i.pixelStorei(i.UNPACK_FLIP_Y_WEBGL,!1),i.pixelStorei(i.UNPACK_PREMULTIPLY_ALPHA_WEBGL,!1),i.pixelStorei(i.UNPACK_COLORSPACE_CONVERSION_WEBGL,i.BROWSER_DEFAULT_WEBGL),i.pixelStorei(i.PACK_ROW_LENGTH,0),i.pixelStorei(i.PACK_SKIP_PIXELS,0),i.pixelStorei(i.PACK_SKIP_ROWS,0),i.pixelStorei(i.UNPACK_ROW_LENGTH,0),i.pixelStorei(i.UNPACK_IMAGE_HEIGHT,0),i.pixelStorei(i.UNPACK_SKIP_PIXELS,0),i.pixelStorei(i.UNPACK_SKIP_ROWS,0),i.pixelStorei(i.UNPACK_SKIP_IMAGES,0),h={},d={},V=null,Z={},u={},c={},f=new WeakMap,m=[],y=null,p=!1,g=null,x=null,M=null,v=null,E=null,w=null,_=null,b=new Ft(0,0,0),P=0,C=!1,L=null,D=null,I=null,A=null,U=null,Y.set(0,0,i.canvas.width,i.canvas.height),Q.set(0,0,i.canvas.width,i.canvas.height),r.reset(),o.reset(),a.reset()}return{buffers:{color:r,depth:o,stencil:a},enable:ot,disable:Lt,bindFramebuffer:re,drawBuffers:bt,useProgram:jt,setBlending:me,setMaterial:ae,setFlipSided:Re,setCullFace:de,setLineWidth:li,setPolygonOffset:Ve,setScissorTest:kn,activeTexture:zn,bindTexture:Hn,unbindTexture:k,compressedTexImage2D:Gn,compressedTexImage3D:be,texImage2D:S,texImage3D:W,pixelStorei:nt,getParameter:st,updateUBOMapping:j,uniformBlockBinding:tt,texStorage2D:Ht,texStorage3D:R,texSubImage2D:Se,texSubImage3D:_t,compressedTexSubImage2D:Ue,compressedTexSubImage3D:Nt,scissor:lt,viewport:pt,reset:ut}}function OM(i,t,e,n,s,r,o){let a=t.has("WEBGL_multisampled_render_to_texture")?t.get("WEBGL_multisampled_render_to_texture"):null,c=typeof navigator>"u"?!1:/OculusBrowser/g.test(navigator.userAgent),l=new Kt,h=new WeakMap,d=new Set,u,f=new WeakMap,m=new Set,y=new FinalizationRegistry(R=>m.delete(R)),p=!1;try{p=typeof OffscreenCanvas<"u"&&new OffscreenCanvas(1,1).getContext("2d")!==null}catch{}function g(R,S){return p?new OffscreenCanvas(R,S):_r("canvas")}function x(R,S,W){let st=1,nt=Ht(R);if((nt.width>W||nt.height>W)&&(st=W/Math.max(nt.width,nt.height)),st<1)if(typeof HTMLImageElement<"u"&&R instanceof HTMLImageElement||typeof HTMLCanvasElement<"u"&&R instanceof HTMLCanvasElement||typeof ImageBitmap<"u"&&R instanceof ImageBitmap||typeof VideoFrame<"u"&&R instanceof VideoFrame){let lt=Math.floor(st*nt.width),pt=Math.floor(st*nt.height);u===void 0&&(u=g(lt,pt));let j=S?g(lt,pt):u;return j.width=lt,j.height=pt,j.getContext("2d").drawImage(R,0,0,lt,pt),Pt("WebGLRenderer: Texture has been resized from ("+nt.width+"x"+nt.height+") to ("+lt+"x"+pt+")."),j}else return"data"in R&&Pt("WebGLRenderer: Image in DataTexture is too big ("+nt.width+"x"+nt.height+")."),R;return R}function M(R){return R.generateMipmaps}function v(R){i.generateMipmap(R)}function E(R){return R.isWebGLCubeRenderTarget?i.TEXTURE_CUBE_MAP:R.isWebGL3DRenderTarget?i.TEXTURE_3D:R.isWebGLArrayRenderTarget||R.isCompressedArrayTexture?i.TEXTURE_2D_ARRAY:i.TEXTURE_2D}function w(R,S,W,st,nt,lt=!1){if(R!==null){if(i[R]!==void 0)return i[R];Pt("WebGLRenderer: Attempt to use non-existing WebGL internal format '"+R+"'")}let pt;st&&(pt=t.get("EXT_texture_norm16"),pt||Pt("WebGLRenderer: Unable to use normalized textures without EXT_texture_norm16 extension"));let j=S;if(S===i.RED&&(W===i.FLOAT&&(j=i.R32F),W===i.HALF_FLOAT&&(j=i.R16F),W===i.UNSIGNED_BYTE&&(j=i.R8),W===i.UNSIGNED_SHORT&&pt&&(j=pt.R16_EXT),W===i.SHORT&&pt&&(j=pt.R16_SNORM_EXT)),S===i.RED_INTEGER&&(W===i.UNSIGNED_BYTE&&(j=i.R8UI),W===i.UNSIGNED_SHORT&&(j=i.R16UI),W===i.UNSIGNED_INT&&(j=i.R32UI),W===i.BYTE&&(j=i.R8I),W===i.SHORT&&(j=i.R16I),W===i.INT&&(j=i.R32I)),S===i.RG&&(W===i.FLOAT&&(j=i.RG32F),W===i.HALF_FLOAT&&(j=i.RG16F),W===i.UNSIGNED_BYTE&&(j=i.RG8),W===i.UNSIGNED_SHORT&&pt&&(j=pt.RG16_EXT),W===i.SHORT&&pt&&(j=pt.RG16_SNORM_EXT)),S===i.RG_INTEGER&&(W===i.UNSIGNED_BYTE&&(j=i.RG8UI),W===i.UNSIGNED_SHORT&&(j=i.RG16UI),W===i.UNSIGNED_INT&&(j=i.RG32UI),W===i.BYTE&&(j=i.RG8I),W===i.SHORT&&(j=i.RG16I),W===i.INT&&(j=i.RG32I)),S===i.RGB_INTEGER&&(W===i.UNSIGNED_BYTE&&(j=i.RGB8UI),W===i.UNSIGNED_SHORT&&(j=i.RGB16UI),W===i.UNSIGNED_INT&&(j=i.RGB32UI),W===i.BYTE&&(j=i.RGB8I),W===i.SHORT&&(j=i.RGB16I),W===i.INT&&(j=i.RGB32I)),S===i.RGBA_INTEGER&&(W===i.UNSIGNED_BYTE&&(j=i.RGBA8UI),W===i.UNSIGNED_SHORT&&(j=i.RGBA16UI),W===i.UNSIGNED_INT&&(j=i.RGBA32UI),W===i.BYTE&&(j=i.RGBA8I),W===i.SHORT&&(j=i.RGBA16I),W===i.INT&&(j=i.RGBA32I)),S===i.RGB&&(W===i.UNSIGNED_SHORT&&pt&&(j=pt.RGB16_EXT),W===i.SHORT&&pt&&(j=pt.RGB16_SNORM_EXT),W===i.UNSIGNED_INT_5_9_9_9_REV&&(j=i.RGB9_E5),W===i.UNSIGNED_INT_10F_11F_11F_REV&&(j=i.R11F_G11F_B10F)),S===i.RGBA){let tt=lt?po:Yt.getTransfer(nt);W===i.FLOAT&&(j=i.RGBA32F),W===i.HALF_FLOAT&&(j=i.RGBA16F),W===i.UNSIGNED_BYTE&&(j=tt===oe?i.SRGB8_ALPHA8:i.RGBA8),W===i.UNSIGNED_SHORT&&pt&&(j=pt.RGBA16_EXT),W===i.SHORT&&pt&&(j=pt.RGBA16_SNORM_EXT),W===i.UNSIGNED_SHORT_4_4_4_4&&(j=i.RGBA4),W===i.UNSIGNED_SHORT_5_5_5_1&&(j=i.RGB5_A1)}return(j===i.R16F||j===i.R32F||j===i.RG16F||j===i.RG32F||j===i.RGBA16F||j===i.RGBA32F)&&t.get("EXT_color_buffer_float"),j}function _(R,S){let W;return R?S===null||S===ai||S===ks?W=i.DEPTH24_STENCIL8:S===Bn?W=i.DEPTH32F_STENCIL8:S===Or&&(W=i.DEPTH24_STENCIL8,Pt("DepthTexture: 16 bit depth attachment is not supported with stencil. Using 24-bit attachment.")):S===null||S===ai||S===ks?W=i.DEPTH_COMPONENT24:S===Bn?W=i.DEPTH_COMPONENT32F:S===Or&&(W=i.DEPTH_COMPONENT16),W}function b(R,S){return M(R)===!0||R.isFramebufferTexture&&R.minFilter!==Le&&R.minFilter!==ke?Math.log2(Math.max(S.width,S.height))+1:R.mipmaps.length>0?R.mipmaps.length:R.isCompressedTexture&&Array.isArray(R.image)?S.mipmaps.length:1}function P(R){let S=new WeakRef(R);n.get(R).__ref=S,m.add(S),y.register(R,S,S)}function C(R){let S=n.get(R).__ref;S!==void 0&&(m.delete(S),y.unregister(S))}function L(R){I(R.target)}function D(R){A(R.target)}function I(R){R.removeEventListener("dispose",L),C(R),O(R),R.isVideoTexture&&h.delete(R),R.isHTMLTexture&&d.delete(R)}function A(R){R.removeEventListener("dispose",D),C(R),$(R)}function U(){for(let R of m){let S=R.deref();S!==void 0&&(S.isRenderTarget===!0?A(S):I(S))}m.clear(),d.clear()}function O(R){let S=n.get(R);if(S.__webglInit===void 0)return;let W=R.source,st=f.get(W);if(st){let nt=st[S.__cacheKey];nt.usedTimes--,nt.usedTimes===0&&B(R),Object.keys(st).length===0&&f.delete(W)}n.remove(R)}function B(R){let S=n.get(R);i.deleteTexture(S.__webglTexture);let W=R.source,st=f.get(W);delete st[S.__cacheKey],o.memory.textures--}function $(R){let S=n.get(R);S.__depthDisposeCallback&&S.__depthDisposeCallback();let W=R.depthTexture;if(W&&W.renderTarget===R&&I(W),R.isWebGLCubeRenderTarget)for(let nt=0;nt<6;nt++){if(Array.isArray(S.__webglFramebuffer[nt]))for(let lt=0;lt<S.__webglFramebuffer[nt].length;lt++)i.deleteFramebuffer(S.__webglFramebuffer[nt][lt]);else i.deleteFramebuffer(S.__webglFramebuffer[nt]);S.__webglDepthbuffer&&i.deleteRenderbuffer(S.__webglDepthbuffer[nt])}else{if(Array.isArray(S.__webglFramebuffer))for(let nt=0;nt<S.__webglFramebuffer.length;nt++)i.deleteFramebuffer(S.__webglFramebuffer[nt]);else i.deleteFramebuffer(S.__webglFramebuffer);if(S.__webglDepthbuffer&&i.deleteRenderbuffer(S.__webglDepthbuffer),S.__webglMultisampledFramebuffer&&i.deleteFramebuffer(S.__webglMultisampledFramebuffer),S.__webglColorRenderbuffer)for(let nt=0;nt<S.__webglColorRenderbuffer.length;nt++)S.__webglColorRenderbuffer[nt]&&i.deleteRenderbuffer(S.__webglColorRenderbuffer[nt]);S.__webglDepthRenderbuffer&&i.deleteRenderbuffer(S.__webglDepthRenderbuffer)}let st=R.textures;for(let nt=0,lt=st.length;nt<lt;nt++){let pt=n.get(st[nt]);pt.__webglTexture&&(i.deleteTexture(pt.__webglTexture),o.memory.textures--),n.remove(st[nt])}n.remove(R)}let z=0;function V(){z=0}function Z(){return z}function ct(R){z=R}function Tt(){let R=z;return R>=s.maxTextures&&Pt("WebGLTextures: Trying to use "+(R+1)+" texture units while this GPU supports only "+s.maxTextures),z+=1,R}function Y(R){let S=[];return S.push(R.wrapS),S.push(R.wrapT),S.push(R.wrapR||0),S.push(R.magFilter),S.push(R.minFilter),S.push(R.anisotropy),S.push(R.internalFormat),S.push(R.format),S.push(R.type),S.push(R.generateMipmaps),S.push(R.mipmapsAutoUpdate),S.push(R.premultiplyAlpha),S.push(R.flipY),S.push(R.unpackAlignment),S.push(R.colorSpace),S.join()}function Q(R,S){let W=n.get(R);if(R.isVideoTexture&&Ue(R),R.isRenderTargetTexture===!1&&R.isExternalTexture!==!0&&R.version>0&&W.__version!==R.version){let st=R.image;if(st===null)Pt("WebGLRenderer: Texture marked for update but no image data found.");else if(st.complete===!1)Pt("WebGLRenderer: Texture marked for update but image is incomplete");else{ae(W,R,S);return}}else R.isExternalTexture&&(W.__webglTexture=R.sourceTexture?R.sourceTexture:null);e.bindTexture(i.TEXTURE_2D,W.__webglTexture,i.TEXTURE0+S)}function it(R,S){let W=n.get(R);if(R.isRenderTargetTexture===!1&&R.version>0&&W.__version!==R.version){ae(W,R,S);return}else R.isExternalTexture&&(W.__webglTexture=R.sourceTexture?R.sourceTexture:null);e.bindTexture(i.TEXTURE_2D_ARRAY,W.__webglTexture,i.TEXTURE0+S)}function gt(R,S){let W=n.get(R);if(R.isRenderTargetTexture===!1&&R.version>0&&W.__version!==R.version){ae(W,R,S);return}e.bindTexture(i.TEXTURE_3D,W.__webglTexture,i.TEXTURE0+S)}function ot(R,S){let W=n.get(R);if(R.version>0&&W.__version!==R.version){Re(W,R,S);return}e.bindTexture(i.TEXTURE_CUBE_MAP,W.__webglTexture,i.TEXTURE0+S)}let Lt={[as]:i.REPEAT,[qn]:i.CLAMP_TO_EDGE,[gr]:i.MIRRORED_REPEAT},re={[Le]:i.NEAREST,[Cc]:i.NEAREST_MIPMAP_NEAREST,[Bs]:i.NEAREST_MIPMAP_LINEAR,[ke]:i.LINEAR,[Ur]:i.LINEAR_MIPMAP_NEAREST,[$n]:i.LINEAR_MIPMAP_LINEAR},bt={[Ep]:i.NEVER,[uu]:i.ALWAYS,[Ap]:i.LESS,[lu]:i.LEQUAL,[Rp]:i.EQUAL,[hu]:i.GEQUAL,[Cp]:i.GREATER,[Pp]:i.NOTEQUAL};function jt(R,S){if(S.type===Bn&&t.has("OES_texture_float_linear")===!1&&(S.magFilter===ke||S.magFilter===Ur||S.magFilter===Bs||S.magFilter===$n||S.minFilter===ke||S.minFilter===Ur||S.minFilter===Bs||S.minFilter===$n)&&Pt("WebGLRenderer: Unable to use linear filtering with floating point textures. OES_texture_float_linear not supported on this device."),i.texParameteri(R,i.TEXTURE_WRAP_S,Lt[S.wrapS]),i.texParameteri(R,i.TEXTURE_WRAP_T,Lt[S.wrapT]),(R===i.TEXTURE_3D||R===i.TEXTURE_2D_ARRAY)&&i.texParameteri(R,i.TEXTURE_WRAP_R,Lt[S.wrapR]),i.texParameteri(R,i.TEXTURE_MAG_FILTER,re[S.magFilter]),i.texParameteri(R,i.TEXTURE_MIN_FILTER,re[S.minFilter]),S.compareFunction&&(i.texParameteri(R,i.TEXTURE_COMPARE_MODE,i.COMPARE_REF_TO_TEXTURE),i.texParameteri(R,i.TEXTURE_COMPARE_FUNC,bt[S.compareFunction])),t.has("EXT_texture_filter_anisotropic")===!0){if(S.magFilter===Le||S.minFilter!==Bs&&S.minFilter!==$n||S.type===Bn&&t.has("OES_texture_float_linear")===!1)return;if(S.anisotropy>1||n.get(S).__currentAnisotropy){let W=t.get("EXT_texture_filter_anisotropic");i.texParameterf(R,W.TEXTURE_MAX_ANISOTROPY_EXT,Math.min(S.anisotropy,s.getMaxAnisotropy())),n.get(S).__currentAnisotropy=S.anisotropy}}}function Qt(R,S){let W=!1;R.__webglInit===void 0&&(R.__webglInit=!0,S.addEventListener("dispose",L),P(S));let st=S.source,nt=f.get(st);nt===void 0&&(nt={},f.set(st,nt));let lt=Y(S);if(lt!==R.__cacheKey){nt[lt]===void 0&&(nt[lt]={texture:i.createTexture(),usedTimes:0},o.memory.textures++,W=!0),nt[lt].usedTimes++;let pt=nt[R.__cacheKey];pt!==void 0&&(nt[R.__cacheKey].usedTimes--,pt.usedTimes===0&&B(S)),R.__cacheKey=lt,R.__webglTexture=nt[lt].texture}return W}function Ut(R,S,W){return Math.floor(Math.floor(R/W)/S)}function me(R,S,W,st){let lt=R.updateRanges;if(lt.length===0)e.texSubImage2D(i.TEXTURE_2D,0,0,0,S.width,S.height,W,st,S.data);else{lt.sort((N,et)=>N.start-et.start);let pt=0;for(let N=1;N<lt.length;N++){let et=lt[pt],J=lt[N],dt=et.start+et.count,at=Ut(J.start,S.width,4),ht=Ut(et.start,S.width,4);J.start<=dt+1&&at===ht&&Ut(J.start+J.count-1,S.width,4)===at?et.count=Math.max(et.count,J.start+J.count-et.start):(++pt,lt[pt]=J)}lt.length=pt+1;let j=e.getParameter(i.UNPACK_ROW_LENGTH),tt=e.getParameter(i.UNPACK_SKIP_PIXELS),ut=e.getParameter(i.UNPACK_SKIP_ROWS);e.pixelStorei(i.UNPACK_ROW_LENGTH,S.width);for(let N=0,et=lt.length;N<et;N++){let J=lt[N],dt=Math.floor(J.start/4),at=Math.ceil(J.count/4),ht=dt%S.width,It=Math.floor(dt/S.width),Xt=at,rt=1;e.pixelStorei(i.UNPACK_SKIP_PIXELS,ht),e.pixelStorei(i.UNPACK_SKIP_ROWS,It),e.texSubImage2D(i.TEXTURE_2D,0,ht,It,Xt,rt,W,st,S.data)}R.clearUpdateRanges(),e.pixelStorei(i.UNPACK_ROW_LENGTH,j),e.pixelStorei(i.UNPACK_SKIP_PIXELS,tt),e.pixelStorei(i.UNPACK_SKIP_ROWS,ut)}}function ae(R,S,W){let st=i.TEXTURE_2D;(S.isDataArrayTexture||S.isCompressedArrayTexture)&&(st=i.TEXTURE_2D_ARRAY),S.isData3DTexture&&(st=i.TEXTURE_3D);let nt=Qt(R,S),lt=S.source;e.bindTexture(st,R.__webglTexture,i.TEXTURE0+W);let pt=n.get(lt);if(lt.version!==pt.__version||nt===!0){if(e.activeTexture(i.TEXTURE0+W),(typeof ImageBitmap<"u"&&S.image instanceof ImageBitmap)===!1){let rt=Yt.getPrimaries(Yt.workingColorSpace),Dt=S.colorSpace===Vi?null:Yt.getPrimaries(S.colorSpace),Wt=S.colorSpace===Vi||rt===Dt?i.NONE:i.BROWSER_DEFAULT_WEBGL;e.pixelStorei(i.UNPACK_FLIP_Y_WEBGL,S.flipY),e.pixelStorei(i.UNPACK_PREMULTIPLY_ALPHA_WEBGL,S.premultiplyAlpha),e.pixelStorei(i.UNPACK_COLORSPACE_CONVERSION_WEBGL,Wt)}e.pixelStorei(i.UNPACK_ALIGNMENT,S.unpackAlignment);let tt=x(S.image,!1,s.maxTextureSize);tt=Nt(S,tt);let ut=r.convert(S.format,S.colorSpace),N=r.convert(S.type),et=w(S.internalFormat,ut,N,S.normalized,S.colorSpace,S.isVideoTexture);jt(st,S);let J,dt=S.mipmaps,at=S.isVideoTexture!==!0,ht=pt.__version===void 0||nt===!0,It=lt.dataReady,Xt=b(S,tt);if(S.isDepthTexture)et=_(S.format===Gi,S.type),ht&&(at?e.texStorage2D(i.TEXTURE_2D,1,et,tt.width,tt.height):e.texImage2D(i.TEXTURE_2D,0,et,tt.width,tt.height,0,ut,N,null));else if(S.isDataTexture)if(dt.length>0){at&&ht&&e.texStorage2D(i.TEXTURE_2D,Xt,et,dt[0].width,dt[0].height);for(let rt=0,Dt=dt.length;rt<Dt;rt++)J=dt[rt],at?It&&e.texSubImage2D(i.TEXTURE_2D,rt,0,0,J.width,J.height,ut,N,J.data):e.texImage2D(i.TEXTURE_2D,rt,et,J.width,J.height,0,ut,N,J.data);S.generateMipmaps=!1}else at?(ht&&e.texStorage2D(i.TEXTURE_2D,Xt,et,tt.width,tt.height),It&&me(S,tt,ut,N)):e.texImage2D(i.TEXTURE_2D,0,et,tt.width,tt.height,0,ut,N,tt.data);else if(S.isCompressedTexture)if(S.isCompressedArrayTexture){at&&ht&&e.texStorage3D(i.TEXTURE_2D_ARRAY,Xt,et,dt[0].width,dt[0].height,tt.depth);for(let rt=0,Dt=dt.length;rt<Dt;rt++)if(J=dt[rt],S.format!==Jn)if(ut!==null)if(at){if(It)if(S.layerUpdates.size>0){let Wt=Mu(J.width,J.height,S.format,S.type);for(let yt of S.layerUpdates){let ce=J.data.subarray(yt*Wt/J.data.BYTES_PER_ELEMENT,(yt+1)*Wt/J.data.BYTES_PER_ELEMENT);e.compressedTexSubImage3D(i.TEXTURE_2D_ARRAY,rt,0,0,yt,J.width,J.height,1,ut,ce)}}else e.compressedTexSubImage3D(i.TEXTURE_2D_ARRAY,rt,0,0,0,J.width,J.height,tt.depth,ut,J.data)}else e.compressedTexImage3D(i.TEXTURE_2D_ARRAY,rt,et,J.width,J.height,tt.depth,0,J.data,0,0);else Pt("WebGLRenderer: Attempt to load unsupported compressed texture format in .uploadTexture()");else at?It&&e.texSubImage3D(i.TEXTURE_2D_ARRAY,rt,0,0,0,J.width,J.height,tt.depth,ut,N,J.data):e.texImage3D(i.TEXTURE_2D_ARRAY,rt,et,J.width,J.height,tt.depth,0,ut,N,J.data);S.layerUpdates.size>0&&S.clearLayerUpdates()}else{at&&ht&&e.texStorage2D(i.TEXTURE_2D,Xt,et,dt[0].width,dt[0].height);for(let rt=0,Dt=dt.length;rt<Dt;rt++)J=dt[rt],S.format!==Jn?ut!==null?at?It&&e.compressedTexSubImage2D(i.TEXTURE_2D,rt,0,0,J.width,J.height,ut,J.data):e.compressedTexImage2D(i.TEXTURE_2D,rt,et,J.width,J.height,0,J.data):Pt("WebGLRenderer: Attempt to load unsupported compressed texture format in .uploadTexture()"):at?It&&e.texSubImage2D(i.TEXTURE_2D,rt,0,0,J.width,J.height,ut,N,J.data):e.texImage2D(i.TEXTURE_2D,rt,et,J.width,J.height,0,ut,N,J.data)}else if(S.isDataArrayTexture)if(at){if(ht&&e.texStorage3D(i.TEXTURE_2D_ARRAY,Xt,et,tt.width,tt.height,tt.depth),It)if(S.layerUpdates.size>0){let rt=Mu(tt.width,tt.height,S.format,S.type);for(let Dt of S.layerUpdates){let Wt=tt.data.subarray(Dt*rt/tt.data.BYTES_PER_ELEMENT,(Dt+1)*rt/tt.data.BYTES_PER_ELEMENT);e.texSubImage3D(i.TEXTURE_2D_ARRAY,0,0,0,Dt,tt.width,tt.height,1,ut,N,Wt)}S.clearLayerUpdates()}else e.texSubImage3D(i.TEXTURE_2D_ARRAY,0,0,0,0,tt.width,tt.height,tt.depth,ut,N,tt.data)}else e.texImage3D(i.TEXTURE_2D_ARRAY,0,et,tt.width,tt.height,tt.depth,0,ut,N,tt.data);else if(S.isData3DTexture)at?(ht&&e.texStorage3D(i.TEXTURE_3D,Xt,et,tt.width,tt.height,tt.depth),It&&e.texSubImage3D(i.TEXTURE_3D,0,0,0,0,tt.width,tt.height,tt.depth,ut,N,tt.data)):e.texImage3D(i.TEXTURE_3D,0,et,tt.width,tt.height,tt.depth,0,ut,N,tt.data);else if(S.isFramebufferTexture){if(ht)if(at)e.texStorage2D(i.TEXTURE_2D,Xt,et,tt.width,tt.height);else{let rt=tt.width,Dt=tt.height;for(let Wt=0;Wt<Xt;Wt++)e.texImage2D(i.TEXTURE_2D,Wt,et,rt,Dt,0,ut,N,null),rt>>=1,Dt>>=1}}else if(S.isHTMLTexture){if("texElementImage2D"in i){let rt=i.canvas;if(rt.hasAttribute("layoutsubtree")||rt.setAttribute("layoutsubtree","true"),tt.parentNode!==rt){rt.appendChild(tt),d.add(S),rt.onpaint=Dt=>{let Wt=Dt.changedElements;for(let yt of d)Wt.includes(yt.image)&&(yt.needsUpdate=!0)},rt.requestPaint();return}if(i.texElementImage2D.length===3)i.texElementImage2D(i.TEXTURE_2D,i.RGBA8,tt);else{let Wt=i.RGBA,yt=i.RGBA,ce=i.UNSIGNED_BYTE;i.texElementImage2D(i.TEXTURE_2D,0,Wt,yt,ce,tt)}i.texParameteri(i.TEXTURE_2D,i.TEXTURE_MIN_FILTER,i.LINEAR),i.texParameteri(i.TEXTURE_2D,i.TEXTURE_WRAP_S,i.CLAMP_TO_EDGE),i.texParameteri(i.TEXTURE_2D,i.TEXTURE_WRAP_T,i.CLAMP_TO_EDGE)}}else if(dt.length>0){if(at&&ht){let rt=Ht(dt[0]);e.texStorage2D(i.TEXTURE_2D,Xt,et,rt.width,rt.height)}for(let rt=0,Dt=dt.length;rt<Dt;rt++)J=dt[rt],at?It&&e.texSubImage2D(i.TEXTURE_2D,rt,0,0,ut,N,J):e.texImage2D(i.TEXTURE_2D,rt,et,ut,N,J);S.generateMipmaps=!1}else if(at){if(ht){let rt=Ht(tt);e.texStorage2D(i.TEXTURE_2D,Xt,et,rt.width,rt.height)}It&&e.texSubImage2D(i.TEXTURE_2D,0,0,0,ut,N,tt)}else e.texImage2D(i.TEXTURE_2D,0,et,ut,N,tt);M(S)&&S.mipmapsAutoUpdate===!0&&v(st),pt.__version=lt.version,S.onUpdate&&S.onUpdate(S)}R.__version=S.version}function Re(R,S,W){if(S.image.length!==6)return;let st=Qt(R,S),nt=S.source;e.bindTexture(i.TEXTURE_CUBE_MAP,R.__webglTexture,i.TEXTURE0+W);let lt=n.get(nt);if(nt.version!==lt.__version||st===!0){e.activeTexture(i.TEXTURE0+W);let pt=Yt.getPrimaries(Yt.workingColorSpace),j=S.colorSpace===Vi?null:Yt.getPrimaries(S.colorSpace),tt=S.colorSpace===Vi||pt===j?i.NONE:i.BROWSER_DEFAULT_WEBGL;e.pixelStorei(i.UNPACK_FLIP_Y_WEBGL,S.flipY),e.pixelStorei(i.UNPACK_PREMULTIPLY_ALPHA_WEBGL,S.premultiplyAlpha),e.pixelStorei(i.UNPACK_ALIGNMENT,S.unpackAlignment),e.pixelStorei(i.UNPACK_COLORSPACE_CONVERSION_WEBGL,tt);let ut=S.isCompressedTexture||S.image[0].isCompressedTexture,N=S.image[0]&&S.image[0].isDataTexture,et=[];for(let yt=0;yt<6;yt++)!ut&&!N?et[yt]=x(S.image[yt],!0,s.maxCubemapSize):et[yt]=N?S.image[yt].image:S.image[yt],et[yt]=Nt(S,et[yt]);let J=et[0],dt=r.convert(S.format,S.colorSpace),at=r.convert(S.type),ht=w(S.internalFormat,dt,at,S.normalized,S.colorSpace),It=S.isVideoTexture!==!0,Xt=lt.__version===void 0||st===!0,rt=nt.dataReady,Dt=b(S,J);jt(i.TEXTURE_CUBE_MAP,S);let Wt;if(S.isDepthTexture){if(ht=_(S.format===Gi,S.type),Xt)if(It)e.texStorage2D(i.TEXTURE_CUBE_MAP,1,ht,J.width,J.height);else for(let yt=0;yt<6;yt++)e.texImage2D(i.TEXTURE_CUBE_MAP_POSITIVE_X+yt,0,ht,J.width,J.height,0,dt,at,null)}else if(ut){It&&Xt&&e.texStorage2D(i.TEXTURE_CUBE_MAP,Dt,ht,J.width,J.height);for(let yt=0;yt<6;yt++){Wt=et[yt].mipmaps;for(let ce=0;ce<Wt.length;ce++){let We=Wt[ce];S.format!==Jn?dt!==null?It?rt&&e.compressedTexSubImage2D(i.TEXTURE_CUBE_MAP_POSITIVE_X+yt,ce,0,0,We.width,We.height,dt,We.data):e.compressedTexImage2D(i.TEXTURE_CUBE_MAP_POSITIVE_X+yt,ce,ht,We.width,We.height,0,We.data):Pt("WebGLRenderer: Attempt to load unsupported compressed texture format in .setTextureCube()"):It?rt&&e.texSubImage2D(i.TEXTURE_CUBE_MAP_POSITIVE_X+yt,ce,0,0,We.width,We.height,dt,at,We.data):e.texImage2D(i.TEXTURE_CUBE_MAP_POSITIVE_X+yt,ce,ht,We.width,We.height,0,dt,at,We.data)}}}else{if(Wt=S.mipmaps,It&&Xt){Wt.length>0&&Dt++;let yt=Ht(et[0]);e.texStorage2D(i.TEXTURE_CUBE_MAP,Dt,ht,yt.width,yt.height)}for(let yt=0;yt<6;yt++)if(N){It?rt&&e.texSubImage2D(i.TEXTURE_CUBE_MAP_POSITIVE_X+yt,0,0,0,et[yt].width,et[yt].height,dt,at,et[yt].data):e.texImage2D(i.TEXTURE_CUBE_MAP_POSITIVE_X+yt,0,ht,et[yt].width,et[yt].height,0,dt,at,et[yt].data);for(let ce=0;ce<Wt.length;ce++){let Yi=Wt[ce].image[yt].image;It?rt&&e.texSubImage2D(i.TEXTURE_CUBE_MAP_POSITIVE_X+yt,ce+1,0,0,Yi.width,Yi.height,dt,at,Yi.data):e.texImage2D(i.TEXTURE_CUBE_MAP_POSITIVE_X+yt,ce+1,ht,Yi.width,Yi.height,0,dt,at,Yi.data)}}else{It?rt&&e.texSubImage2D(i.TEXTURE_CUBE_MAP_POSITIVE_X+yt,0,0,0,dt,at,et[yt]):e.texImage2D(i.TEXTURE_CUBE_MAP_POSITIVE_X+yt,0,ht,dt,at,et[yt]);for(let ce=0;ce<Wt.length;ce++){let We=Wt[ce];It?rt&&e.texSubImage2D(i.TEXTURE_CUBE_MAP_POSITIVE_X+yt,ce+1,0,0,dt,at,We.image[yt]):e.texImage2D(i.TEXTURE_CUBE_MAP_POSITIVE_X+yt,ce+1,ht,dt,at,We.image[yt])}}}M(S)&&S.mipmapsAutoUpdate===!0&&v(i.TEXTURE_CUBE_MAP),lt.__version=nt.version,S.onUpdate&&S.onUpdate(S)}R.__version=S.version}function de(R,S,W,st,nt,lt){let pt=r.convert(W.format,W.colorSpace),j=r.convert(W.type),tt=w(W.internalFormat,pt,j,W.normalized,W.colorSpace),ut=n.get(S),N=n.get(W);if(N.__renderTarget=S,!ut.__hasExternalTextures){let et=Math.max(1,S.width>>lt),J=Math.max(1,S.height>>lt);nt===i.TEXTURE_3D||nt===i.TEXTURE_2D_ARRAY?e.texImage3D(nt,lt,tt,et,J,S.depth,0,pt,j,null):e.texImage2D(nt,lt,tt,et,J,0,pt,j,null)}e.bindFramebuffer(i.FRAMEBUFFER,R),_t(S)?a.framebufferTexture2DMultisampleEXT(i.FRAMEBUFFER,st,nt,N.__webglTexture,0,Se(S)):(nt===i.TEXTURE_2D||nt>=i.TEXTURE_CUBE_MAP_POSITIVE_X&&nt<=i.TEXTURE_CUBE_MAP_NEGATIVE_Z)&&i.framebufferTexture2D(i.FRAMEBUFFER,st,nt,N.__webglTexture,lt),e.bindFramebuffer(i.FRAMEBUFFER,null)}function li(R,S,W){if(i.bindRenderbuffer(i.RENDERBUFFER,R),S.depthBuffer){let st=S.depthTexture,nt=st&&st.isDepthTexture?st.type:null,lt=_(S.stencilBuffer,nt),pt=S.stencilBuffer?i.DEPTH_STENCIL_ATTACHMENT:i.DEPTH_ATTACHMENT;_t(S)?a.renderbufferStorageMultisampleEXT(i.RENDERBUFFER,Se(S),lt,S.width,S.height):W?i.renderbufferStorageMultisample(i.RENDERBUFFER,Se(S),lt,S.width,S.height):i.renderbufferStorage(i.RENDERBUFFER,lt,S.width,S.height),i.framebufferRenderbuffer(i.FRAMEBUFFER,pt,i.RENDERBUFFER,R)}else{let st=S.textures;for(let nt=0;nt<st.length;nt++){let lt=st[nt],pt=r.convert(lt.format,lt.colorSpace),j=r.convert(lt.type),tt=w(lt.internalFormat,pt,j,lt.normalized,lt.colorSpace);_t(S)?a.renderbufferStorageMultisampleEXT(i.RENDERBUFFER,Se(S),tt,S.width,S.height):W?i.renderbufferStorageMultisample(i.RENDERBUFFER,Se(S),tt,S.width,S.height):i.renderbufferStorage(i.RENDERBUFFER,tt,S.width,S.height)}}i.bindRenderbuffer(i.RENDERBUFFER,null)}function Ve(R,S,W){let st=S.isWebGLCubeRenderTarget===!0;if(e.bindFramebuffer(i.FRAMEBUFFER,R),!(S.depthTexture&&S.depthTexture.isDepthTexture))throw new Error("THREE.WebGLTextures: renderTarget.depthTexture must be an instance of THREE.DepthTexture.");let nt=n.get(S.depthTexture);nt.__renderTarget=S;let lt=st?S.depthTexture.image[0]:S.depthTexture.image;(!nt.__webglTexture||lt.width!==S.width||lt.height!==S.height)&&(lt.width=S.width,lt.height=S.height,S.depthTexture.needsUpdate=!0),st?ot(S.depthTexture,0):Q(S.depthTexture,0);let pt=nt.__webglTexture,j=Se(S),tt=st?i.TEXTURE_CUBE_MAP_POSITIVE_X+W:i.TEXTURE_2D,ut=S.depthTexture.format===Gi?i.DEPTH_STENCIL_ATTACHMENT:i.DEPTH_ATTACHMENT;if(S.depthTexture.format===Di)_t(S)?a.framebufferTexture2DMultisampleEXT(i.FRAMEBUFFER,ut,tt,pt,0,j):i.framebufferTexture2D(i.FRAMEBUFFER,ut,tt,pt,0);else if(S.depthTexture.format===Gi)_t(S)?a.framebufferTexture2DMultisampleEXT(i.FRAMEBUFFER,ut,tt,pt,0,j):i.framebufferTexture2D(i.FRAMEBUFFER,ut,tt,pt,0);else throw new Error("THREE.WebGLTextures: Unknown depthTexture format.")}function kn(R){let S=n.get(R),W=R.isWebGLCubeRenderTarget===!0;if(S.__boundDepthTexture!==R.depthTexture){let st=R.depthTexture;if(S.__depthDisposeCallback&&S.__depthDisposeCallback(),st){let nt=()=>{delete S.__boundDepthTexture,delete S.__depthDisposeCallback,st.removeEventListener("dispose",nt)};st.addEventListener("dispose",nt),S.__depthDisposeCallback=nt}S.__boundDepthTexture=st}if(R.depthTexture&&!S.__autoAllocateDepthBuffer)if(W)for(let st=0;st<6;st++)Ve(S.__webglFramebuffer[st],R,st);else R.texture.mipmaps.length>0?Ve(S.__webglFramebuffer[0],R,0):Ve(S.__webglFramebuffer,R,0);else if(W){S.__webglDepthbuffer=[];for(let st=0;st<6;st++)if(e.bindFramebuffer(i.FRAMEBUFFER,S.__webglFramebuffer[st]),S.__webglDepthbuffer[st]===void 0)S.__webglDepthbuffer[st]=i.createRenderbuffer(),li(S.__webglDepthbuffer[st],R,!1);else{let nt=R.stencilBuffer?i.DEPTH_STENCIL_ATTACHMENT:i.DEPTH_ATTACHMENT,lt=S.__webglDepthbuffer[st];i.bindRenderbuffer(i.RENDERBUFFER,lt),i.framebufferRenderbuffer(i.FRAMEBUFFER,nt,i.RENDERBUFFER,lt)}}else if(R.texture.mipmaps.length>0?e.bindFramebuffer(i.FRAMEBUFFER,S.__webglFramebuffer[0]):e.bindFramebuffer(i.FRAMEBUFFER,S.__webglFramebuffer),S.__webglDepthbuffer===void 0)S.__webglDepthbuffer=i.createRenderbuffer(),li(S.__webglDepthbuffer,R,!1);else{let nt=R.stencilBuffer?i.DEPTH_STENCIL_ATTACHMENT:i.DEPTH_ATTACHMENT,lt=S.__webglDepthbuffer;i.bindRenderbuffer(i.RENDERBUFFER,lt),i.framebufferRenderbuffer(i.FRAMEBUFFER,nt,i.RENDERBUFFER,lt)}e.bindFramebuffer(i.FRAMEBUFFER,null)}function zn(R,S,W){let st=n.get(R);S!==void 0&&de(st.__webglFramebuffer,R,R.texture,i.COLOR_ATTACHMENT0,i.TEXTURE_2D,0),W!==void 0&&kn(R)}function Hn(R){let S=R.texture,W=n.get(R),st=n.get(S);R.addEventListener("dispose",D),P(R);let nt=R.textures,lt=R.isWebGLCubeRenderTarget===!0,pt=nt.length>1;if(pt||(st.__webglTexture===void 0&&(st.__webglTexture=i.createTexture()),st.__version=S.version,o.memory.textures++),lt){W.__webglFramebuffer=[];for(let j=0;j<6;j++)if(S.mipmaps.length>0){W.__webglFramebuffer[j]=[];for(let tt=0;tt<S.mipmaps.length;tt++)W.__webglFramebuffer[j][tt]=i.createFramebuffer()}else W.__webglFramebuffer[j]=i.createFramebuffer()}else{if(S.mipmaps.length>0){W.__webglFramebuffer=[];for(let j=0;j<S.mipmaps.length;j++)W.__webglFramebuffer[j]=i.createFramebuffer()}else W.__webglFramebuffer=i.createFramebuffer();if(pt)for(let j=0,tt=nt.length;j<tt;j++){let ut=n.get(nt[j]);ut.__webglTexture===void 0&&(ut.__webglTexture=i.createTexture(),o.memory.textures++)}if(R.samples>0&&_t(R)===!1){W.__webglMultisampledFramebuffer=i.createFramebuffer(),W.__webglColorRenderbuffer=[],e.bindFramebuffer(i.FRAMEBUFFER,W.__webglMultisampledFramebuffer);for(let j=0;j<nt.length;j++){let tt=nt[j];W.__webglColorRenderbuffer[j]=i.createRenderbuffer(),i.bindRenderbuffer(i.RENDERBUFFER,W.__webglColorRenderbuffer[j]);let ut=r.convert(tt.format,tt.colorSpace),N=r.convert(tt.type),et=w(tt.internalFormat,ut,N,tt.normalized,tt.colorSpace,R.isXRRenderTarget===!0),J=Se(R);i.renderbufferStorageMultisample(i.RENDERBUFFER,J,et,R.width,R.height),i.framebufferRenderbuffer(i.FRAMEBUFFER,i.COLOR_ATTACHMENT0+j,i.RENDERBUFFER,W.__webglColorRenderbuffer[j])}i.bindRenderbuffer(i.RENDERBUFFER,null),R.depthBuffer&&(W.__webglDepthRenderbuffer=i.createRenderbuffer(),li(W.__webglDepthRenderbuffer,R,!0)),e.bindFramebuffer(i.FRAMEBUFFER,null)}}if(lt){e.bindTexture(i.TEXTURE_CUBE_MAP,st.__webglTexture),jt(i.TEXTURE_CUBE_MAP,S);for(let j=0;j<6;j++)if(S.mipmaps.length>0)for(let tt=0;tt<S.mipmaps.length;tt++)de(W.__webglFramebuffer[j][tt],R,S,i.COLOR_ATTACHMENT0,i.TEXTURE_CUBE_MAP_POSITIVE_X+j,tt);else de(W.__webglFramebuffer[j],R,S,i.COLOR_ATTACHMENT0,i.TEXTURE_CUBE_MAP_POSITIVE_X+j,0);M(S)?v(i.TEXTURE_CUBE_MAP):S.mipmaps.length>0&&i.texParameteri(i.TEXTURE_CUBE_MAP,i.TEXTURE_MAX_LEVEL,S.mipmaps.length-1),e.unbindTexture()}else if(pt){for(let j=0,tt=nt.length;j<tt;j++){let ut=nt[j],N=n.get(ut),et=i.TEXTURE_2D;(R.isWebGL3DRenderTarget||R.isWebGLArrayRenderTarget)&&(et=R.isWebGL3DRenderTarget?i.TEXTURE_3D:i.TEXTURE_2D_ARRAY),e.bindTexture(et,N.__webglTexture),jt(et,ut),de(W.__webglFramebuffer,R,ut,i.COLOR_ATTACHMENT0+j,et,0),M(ut)&&v(et)}e.unbindTexture()}else{let j=i.TEXTURE_2D;if((R.isWebGL3DRenderTarget||R.isWebGLArrayRenderTarget)&&(j=R.isWebGL3DRenderTarget?i.TEXTURE_3D:i.TEXTURE_2D_ARRAY),e.bindTexture(j,st.__webglTexture),jt(j,S),S.mipmaps.length>0)for(let tt=0;tt<S.mipmaps.length;tt++)de(W.__webglFramebuffer[tt],R,S,i.COLOR_ATTACHMENT0,j,tt);else de(W.__webglFramebuffer,R,S,i.COLOR_ATTACHMENT0,j,0);M(S)?v(j):S.mipmaps.length>0&&i.texParameteri(j,i.TEXTURE_MAX_LEVEL,S.mipmaps.length-1),e.unbindTexture()}R.depthBuffer&&kn(R)}function k(R){let S=R.textures;for(let W=0,st=S.length;W<st;W++){let nt=S[W];if(M(nt)&&nt.mipmapsAutoUpdate===!0){let lt=E(R),pt=n.get(nt).__webglTexture;e.bindTexture(lt,pt),v(lt),e.unbindTexture()}}}let Gn=[];function be(R){if(R.samples>0){if(_t(R)===!1){let S=R.textures,W=R.width,st=R.height,nt=i.COLOR_BUFFER_BIT,lt=R.stencilBuffer?i.DEPTH_STENCIL_ATTACHMENT:i.DEPTH_ATTACHMENT,pt=n.get(R),j=S.length>1;if(j)for(let ut=0;ut<S.length;ut++)e.bindFramebuffer(i.FRAMEBUFFER,pt.__webglMultisampledFramebuffer),i.framebufferRenderbuffer(i.FRAMEBUFFER,i.COLOR_ATTACHMENT0+ut,i.RENDERBUFFER,null),e.bindFramebuffer(i.FRAMEBUFFER,pt.__webglFramebuffer),i.framebufferTexture2D(i.DRAW_FRAMEBUFFER,i.COLOR_ATTACHMENT0+ut,i.TEXTURE_2D,null,0);e.bindFramebuffer(i.READ_FRAMEBUFFER,pt.__webglMultisampledFramebuffer),R.texture.mipmaps.length>0?e.bindFramebuffer(i.DRAW_FRAMEBUFFER,pt.__webglFramebuffer[0]):e.bindFramebuffer(i.DRAW_FRAMEBUFFER,pt.__webglFramebuffer);for(let ut=0;ut<S.length;ut++){if(R.resolveDepthBuffer&&(R.depthBuffer&&(nt|=i.DEPTH_BUFFER_BIT),R.stencilBuffer&&R.resolveStencilBuffer&&(nt|=i.STENCIL_BUFFER_BIT)),j){i.framebufferRenderbuffer(i.READ_FRAMEBUFFER,i.COLOR_ATTACHMENT0,i.RENDERBUFFER,pt.__webglColorRenderbuffer[ut]);let N=n.get(S[ut]).__webglTexture;i.framebufferTexture2D(i.DRAW_FRAMEBUFFER,i.COLOR_ATTACHMENT0,i.TEXTURE_2D,N,0)}i.blitFramebuffer(0,0,W,st,0,0,W,st,nt,i.NEAREST),c===!0&&(Gn.length=0,Gn.push(i.COLOR_ATTACHMENT0+ut),R.depthBuffer&&R.storeMultisampledDepthBuffer===!1&&Gn.push(lt),i.invalidateFramebuffer(i.READ_FRAMEBUFFER,Gn))}if(e.bindFramebuffer(i.READ_FRAMEBUFFER,null),e.bindFramebuffer(i.DRAW_FRAMEBUFFER,null),j)for(let ut=0;ut<S.length;ut++){e.bindFramebuffer(i.FRAMEBUFFER,pt.__webglMultisampledFramebuffer),i.framebufferRenderbuffer(i.FRAMEBUFFER,i.COLOR_ATTACHMENT0+ut,i.RENDERBUFFER,pt.__webglColorRenderbuffer[ut]);let N=n.get(S[ut]).__webglTexture;e.bindFramebuffer(i.FRAMEBUFFER,pt.__webglFramebuffer),i.framebufferTexture2D(i.DRAW_FRAMEBUFFER,i.COLOR_ATTACHMENT0+ut,i.TEXTURE_2D,N,0)}e.bindFramebuffer(i.DRAW_FRAMEBUFFER,pt.__webglMultisampledFramebuffer)}else if(R.depthBuffer&&R.storeMultisampledDepthBuffer===!1&&c){let S=R.stencilBuffer?i.DEPTH_STENCIL_ATTACHMENT:i.DEPTH_ATTACHMENT;i.invalidateFramebuffer(i.DRAW_FRAMEBUFFER,[S])}}}function Se(R){return Math.min(s.maxSamples,R.samples)}function _t(R){let S=n.get(R);return R.samples>0&&t.has("WEBGL_multisampled_render_to_texture")===!0&&S.__useRenderToTexture!==!1}function Ue(R){let S=o.render.frame;h.get(R)!==S&&(h.set(R,S),R.update())}function Nt(R,S){let W=R.colorSpace,st=R.format,nt=R.type;return R.isCompressedTexture===!0||R.isVideoTexture===!0||W!==gn&&W!==Vi&&(Yt.getTransfer(W)===oe?(st!==Jn||nt!==Pn)&&Pt("WebGLTextures: sRGB encoded textures have to use RGBAFormat and UnsignedByteType."):Ot("WebGLTextures: Unsupported texture color space:",W)),S}function Ht(R){return typeof HTMLImageElement<"u"&&R instanceof HTMLImageElement?(l.width=R.naturalWidth||R.width,l.height=R.naturalHeight||R.height):typeof VideoFrame<"u"&&R instanceof VideoFrame?(l.width=R.displayWidth,l.height=R.displayHeight):(l.width=R.width,l.height=R.height),l}this.allocateTextureUnit=Tt,this.resetTextureUnits=V,this.getTextureUnits=Z,this.setTextureUnits=ct,this.setTexture2D=Q,this.setTexture2DArray=it,this.setTexture3D=gt,this.setTextureCube=ot,this.rebindTextures=zn,this.setupRenderTarget=Hn,this.updateRenderTargetMipmap=k,this.updateMultisampleRenderTarget=be,this.setupDepthRenderbuffer=kn,this.setupFrameBufferTexture=de,this.useMultisampledRTT=_t,this.dispose=U}function BM(i,t){function e(n,s=Vi){let r,o=Yt.getTransfer(s);if(n===Pn)return i.UNSIGNED_BYTE;if(n===Ic)return i.UNSIGNED_SHORT_4_4_4_4;if(n===Lc)return i.UNSIGNED_SHORT_5_5_5_1;if(n===su)return i.UNSIGNED_INT_5_9_9_9_REV;if(n===ru)return i.UNSIGNED_INT_10F_11F_11F_REV;if(n===nu)return i.BYTE;if(n===iu)return i.SHORT;if(n===Or)return i.UNSIGNED_SHORT;if(n===Pc)return i.INT;if(n===ai)return i.UNSIGNED_INT;if(n===Bn)return i.FLOAT;if(n===ci)return i.HALF_FLOAT;if(n===ou)return i.ALPHA;if(n===au)return i.RGB;if(n===Jn)return i.RGBA;if(n===Di)return i.DEPTH_COMPONENT;if(n===Gi)return i.DEPTH_STENCIL;if(n===Dc)return i.RED;if(n===Nc)return i.RED_INTEGER;if(n===us)return i.RG;if(n===Fc)return i.RG_INTEGER;if(n===Uc)return i.RGBA_INTEGER;if(n===Go||n===Vo||n===Wo||n===Xo)if(o===oe)if(r=t.get("WEBGL_compressed_texture_s3tc_srgb"),r!==null){if(n===Go)return r.COMPRESSED_SRGB_S3TC_DXT1_EXT;if(n===Vo)return r.COMPRESSED_SRGB_ALPHA_S3TC_DXT1_EXT;if(n===Wo)return r.COMPRESSED_SRGB_ALPHA_S3TC_DXT3_EXT;if(n===Xo)return r.COMPRESSED_SRGB_ALPHA_S3TC_DXT5_EXT}else return null;else if(r=t.get("WEBGL_compressed_texture_s3tc"),r!==null){if(n===Go)return r.COMPRESSED_RGB_S3TC_DXT1_EXT;if(n===Vo)return r.COMPRESSED_RGBA_S3TC_DXT1_EXT;if(n===Wo)return r.COMPRESSED_RGBA_S3TC_DXT3_EXT;if(n===Xo)return r.COMPRESSED_RGBA_S3TC_DXT5_EXT}else return null;if(n===Oc||n===Bc||n===kc||n===zc)if(r=t.get("WEBGL_compressed_texture_pvrtc"),r!==null){if(n===Oc)return r.COMPRESSED_RGB_PVRTC_4BPPV1_IMG;if(n===Bc)return r.COMPRESSED_RGB_PVRTC_2BPPV1_IMG;if(n===kc)return r.COMPRESSED_RGBA_PVRTC_4BPPV1_IMG;if(n===zc)return r.COMPRESSED_RGBA_PVRTC_2BPPV1_IMG}else return null;if(n===Hc||n===Gc||n===Vc||n===Wc||n===Xc||n===qo||n===qc)if(r=t.get("WEBGL_compressed_texture_etc"),r!==null){if(n===Hc||n===Gc)return o===oe?r.COMPRESSED_SRGB8_ETC2:r.COMPRESSED_RGB8_ETC2;if(n===Vc)return o===oe?r.COMPRESSED_SRGB8_ALPHA8_ETC2_EAC:r.COMPRESSED_RGBA8_ETC2_EAC;if(n===Wc)return r.COMPRESSED_R11_EAC;if(n===Xc)return r.COMPRESSED_SIGNED_R11_EAC;if(n===qo)return r.COMPRESSED_RG11_EAC;if(n===qc)return r.COMPRESSED_SIGNED_RG11_EAC}else return null;if(n===Yc||n===Kc||n===Zc||n===$c||n===Jc||n===jc||n===Qc||n===tl||n===el||n===nl||n===il||n===sl||n===rl||n===ol)if(r=t.get("WEBGL_compressed_texture_astc"),r!==null){if(n===Yc)return o===oe?r.COMPRESSED_SRGB8_ALPHA8_ASTC_4x4_KHR:r.COMPRESSED_RGBA_ASTC_4x4_KHR;if(n===Kc)return o===oe?r.COMPRESSED_SRGB8_ALPHA8_ASTC_5x4_KHR:r.COMPRESSED_RGBA_ASTC_5x4_KHR;if(n===Zc)return o===oe?r.COMPRESSED_SRGB8_ALPHA8_ASTC_5x5_KHR:r.COMPRESSED_RGBA_ASTC_5x5_KHR;if(n===$c)return o===oe?r.COMPRESSED_SRGB8_ALPHA8_ASTC_6x5_KHR:r.COMPRESSED_RGBA_ASTC_6x5_KHR;if(n===Jc)return o===oe?r.COMPRESSED_SRGB8_ALPHA8_ASTC_6x6_KHR:r.COMPRESSED_RGBA_ASTC_6x6_KHR;if(n===jc)return o===oe?r.COMPRESSED_SRGB8_ALPHA8_ASTC_8x5_KHR:r.COMPRESSED_RGBA_ASTC_8x5_KHR;if(n===Qc)return o===oe?r.COMPRESSED_SRGB8_ALPHA8_ASTC_8x6_KHR:r.COMPRESSED_RGBA_ASTC_8x6_KHR;if(n===tl)return o===oe?r.COMPRESSED_SRGB8_ALPHA8_ASTC_8x8_KHR:r.COMPRESSED_RGBA_ASTC_8x8_KHR;if(n===el)return o===oe?r.COMPRESSED_SRGB8_ALPHA8_ASTC_10x5_KHR:r.COMPRESSED_RGBA_ASTC_10x5_KHR;if(n===nl)return o===oe?r.COMPRESSED_SRGB8_ALPHA8_ASTC_10x6_KHR:r.COMPRESSED_RGBA_ASTC_10x6_KHR;if(n===il)return o===oe?r.COMPRESSED_SRGB8_ALPHA8_ASTC_10x8_KHR:r.COMPRESSED_RGBA_ASTC_10x8_KHR;if(n===sl)return o===oe?r.COMPRESSED_SRGB8_ALPHA8_ASTC_10x10_KHR:r.COMPRESSED_RGBA_ASTC_10x10_KHR;if(n===rl)return o===oe?r.COMPRESSED_SRGB8_ALPHA8_ASTC_12x10_KHR:r.COMPRESSED_RGBA_ASTC_12x10_KHR;if(n===ol)return o===oe?r.COMPRESSED_SRGB8_ALPHA8_ASTC_12x12_KHR:r.COMPRESSED_RGBA_ASTC_12x12_KHR}else return null;if(n===al||n===cl||n===ll)if(r=t.get("EXT_texture_compression_bptc"),r!==null){if(n===al)return o===oe?r.COMPRESSED_SRGB_ALPHA_BPTC_UNORM_EXT:r.COMPRESSED_RGBA_BPTC_UNORM_EXT;if(n===cl)return r.COMPRESSED_RGB_BPTC_SIGNED_FLOAT_EXT;if(n===ll)return r.COMPRESSED_RGB_BPTC_UNSIGNED_FLOAT_EXT}else return null;if(n===hl||n===ul||n===Yo||n===dl)if(r=t.get("EXT_texture_compression_rgtc"),r!==null){if(n===hl)return r.COMPRESSED_RED_RGTC1_EXT;if(n===ul)return r.COMPRESSED_SIGNED_RED_RGTC1_EXT;if(n===Yo)return r.COMPRESSED_RED_GREEN_RGTC2_EXT;if(n===dl)return r.COMPRESSED_SIGNED_RED_GREEN_RGTC2_EXT}else return null;return n===ks?i.UNSIGNED_INT_24_8:i[n]!==void 0?i[n]:null}return{convert:e}}function GM(i,t){function e(p,g){p.matrixAutoUpdate===!0&&p.updateMatrix(),g.value.copy(p.matrix)}function n(p,g){g.color.getRGB(p.fogColor.value,_u(i)),g.isFog?(p.fogNear.value=g.near,p.fogFar.value=g.far):g.isFogExp2&&(p.fogDensity.value=g.density)}function s(p,g,x,M,v){g.isNodeMaterial?g.uniformsNeedUpdate=!1:g.isMeshBasicMaterial?r(p,g):g.isMeshLambertMaterial?(r(p,g),g.envMap&&(p.envMapIntensity.value=g.envMapIntensity)):g.isMeshToonMaterial?(r(p,g),d(p,g)):g.isMeshPhongMaterial?(r(p,g),h(p,g),g.envMap&&(p.envMapIntensity.value=g.envMapIntensity)):g.isMeshStandardMaterial?(r(p,g),u(p,g),g.isMeshPhysicalMaterial&&f(p,g,v)):g.isMeshMatcapMaterial?(r(p,g),m(p,g)):g.isMeshDepthMaterial?r(p,g):g.isMeshDistanceMaterial?(r(p,g),y(p,g)):g.isMeshNormalMaterial?r(p,g):g.isLineBasicMaterial?(o(p,g),g.isLineDashedMaterial&&a(p,g)):g.isPointsMaterial?c(p,g,x,M):g.isSpriteMaterial?l(p,g):g.isShadowMaterial?(p.color.value.copy(g.color),p.opacity.value=g.opacity):g.isShaderMaterial&&(g.uniformsNeedUpdate=!1)}function r(p,g){p.opacity.value=g.opacity,g.color&&p.diffuse.value.copy(g.color),g.emissive&&p.emissive.value.copy(g.emissive).multiplyScalar(g.emissiveIntensity),g.map&&(p.map.value=g.map,e(g.map,p.mapTransform)),g.alphaMap&&(p.alphaMap.value=g.alphaMap,e(g.alphaMap,p.alphaMapTransform)),g.bumpMap&&(p.bumpMap.value=g.bumpMap,e(g.bumpMap,p.bumpMapTransform),p.bumpScale.value=g.bumpScale,g.side===vn&&(p.bumpScale.value*=-1)),g.normalMap&&(p.normalMap.value=g.normalMap,e(g.normalMap,p.normalMapTransform),p.normalScale.value.copy(g.normalScale),g.side===vn&&p.normalScale.value.negate()),g.displacementMap&&(p.displacementMap.value=g.displacementMap,e(g.displacementMap,p.displacementMapTransform),p.displacementScale.value=g.displacementScale,p.displacementBias.value=g.displacementBias),g.emissiveMap&&(p.emissiveMap.value=g.emissiveMap,e(g.emissiveMap,p.emissiveMapTransform)),g.specularMap&&(p.specularMap.value=g.specularMap,e(g.specularMap,p.specularMapTransform)),g.alphaTest>0&&(p.alphaTest.value=g.alphaTest);let x=t.get(g),M=x.envMap,v=x.envMapRotation;M&&(p.envMap.value=M,p.envMapRotation.value.setFromMatrix4(HM.makeRotationFromEuler(v)).transpose(),M.isCubeTexture&&M.isRenderTargetTexture===!1&&p.envMapRotation.value.premultiply(gm),p.reflectivity.value=g.reflectivity,p.ior.value=g.ior,p.refractionRatio.value=g.refractionRatio),g.lightMap&&(p.lightMap.value=g.lightMap,p.lightMapIntensity.value=g.lightMapIntensity,e(g.lightMap,p.lightMapTransform)),g.aoMap&&(p.aoMap.value=g.aoMap,p.aoMapIntensity.value=g.aoMapIntensity,e(g.aoMap,p.aoMapTransform))}function o(p,g){p.diffuse.value.copy(g.color),p.opacity.value=g.opacity,g.map&&(p.map.value=g.map,e(g.map,p.mapTransform))}function a(p,g){p.dashSize.value=g.dashSize,p.totalSize.value=g.dashSize+g.gapSize,p.scale.value=g.scale}function c(p,g,x,M){p.diffuse.value.copy(g.color),p.opacity.value=g.opacity,p.size.value=g.size*x,p.scale.value=M*.5,g.map&&(p.map.value=g.map,e(g.map,p.uvTransform)),g.alphaMap&&(p.alphaMap.value=g.alphaMap,e(g.alphaMap,p.alphaMapTransform)),g.alphaTest>0&&(p.alphaTest.value=g.alphaTest)}function l(p,g){p.diffuse.value.copy(g.color),p.opacity.value=g.opacity,p.rotation.value=g.rotation,g.map&&(p.map.value=g.map,e(g.map,p.mapTransform)),g.alphaMap&&(p.alphaMap.value=g.alphaMap,e(g.alphaMap,p.alphaMapTransform)),g.alphaTest>0&&(p.alphaTest.value=g.alphaTest)}function h(p,g){p.specular.value.copy(g.specular),p.shininess.value=Math.max(g.shininess,1e-4)}function d(p,g){g.gradientMap&&(p.gradientMap.value=g.gradientMap)}function u(p,g){p.metalness.value=g.metalness,g.metalnessMap&&(p.metalnessMap.value=g.metalnessMap,e(g.metalnessMap,p.metalnessMapTransform)),p.roughness.value=g.roughness,g.roughnessMap&&(p.roughnessMap.value=g.roughnessMap,e(g.roughnessMap,p.roughnessMapTransform)),g.envMap&&(p.envMapIntensity.value=g.envMapIntensity)}function f(p,g,x){p.ior.value=g.ior,g.diffuseRoughness>0&&(p.diffuseRoughness.value=g.diffuseRoughness,g.diffuseRoughnessMap&&(p.diffuseRoughnessMap.value=g.diffuseRoughnessMap,e(g.diffuseRoughnessMap,p.diffuseRoughnessMapTransform))),g.sheen>0&&(p.sheenColor.value.copy(g.sheenColor).multiplyScalar(g.sheen),p.sheenRoughness.value=g.sheenRoughness,g.sheenColorMap&&(p.sheenColorMap.value=g.sheenColorMap,e(g.sheenColorMap,p.sheenColorMapTransform)),g.sheenRoughnessMap&&(p.sheenRoughnessMap.value=g.sheenRoughnessMap,e(g.sheenRoughnessMap,p.sheenRoughnessMapTransform))),g.clearcoat>0&&(p.clearcoat.value=g.clearcoat,p.clearcoatRoughness.value=g.clearcoatRoughness,g.clearcoatMap&&(p.clearcoatMap.value=g.clearcoatMap,e(g.clearcoatMap,p.clearcoatMapTransform)),g.clearcoatRoughnessMap&&(p.clearcoatRoughnessMap.value=g.clearcoatRoughnessMap,e(g.clearcoatRoughnessMap,p.clearcoatRoughnessMapTransform)),g.clearcoatNormalMap&&(p.clearcoatNormalMap.value=g.clearcoatNormalMap,e(g.clearcoatNormalMap,p.clearcoatNormalMapTransform),p.clearcoatNormalScale.value.copy(g.clearcoatNormalScale),g.side===vn&&p.clearcoatNormalScale.value.negate())),g.dispersion>0&&(p.dispersion.value=g.dispersion),g.retroreflectivity>0&&(p.retroreflectivity.value=g.retroreflectivity),g.iridescence>0&&(p.iridescence.value=g.iridescence,p.iridescenceIOR.value=g.iridescenceIOR,p.iridescenceThicknessMinimum.value=g.iridescenceThicknessMinimum,p.iridescenceThicknessMaximum.value=g.iridescenceThicknessMaximum,g.iridescenceMap&&(p.iridescenceMap.value=g.iridescenceMap,e(g.iridescenceMap,p.iridescenceMapTransform)),g.iridescenceThicknessMap&&(p.iridescenceThicknessMap.value=g.iridescenceThicknessMap,e(g.iridescenceThicknessMap,p.iridescenceThicknessMapTransform))),g.transmission>0&&(p.transmission.value=g.transmission,p.transmissionSamplerMap.value=x.texture,p.transmissionSamplerSize.value.set(x.width,x.height),g.transmissionMap&&(p.transmissionMap.value=g.transmissionMap,e(g.transmissionMap,p.transmissionMapTransform)),p.thickness.value=g.thickness,g.thicknessMap&&(p.thicknessMap.value=g.thicknessMap,e(g.thicknessMap,p.thicknessMapTransform)),p.attenuationDistance.value=g.attenuationDistance,p.attenuationColor.value.copy(g.attenuationColor)),g.anisotropy>0&&(p.anisotropyVector.value.set(g.anisotropy*Math.cos(g.anisotropyRotation),g.anisotropy*Math.sin(g.anisotropyRotation)),g.anisotropyMap&&(p.anisotropyMap.value=g.anisotropyMap,e(g.anisotropyMap,p.anisotropyMapTransform))),p.specularIntensity.value=g.specularIntensity,p.specularColor.value.copy(g.specularColor),g.specularColorMap&&(p.specularColorMap.value=g.specularColorMap,e(g.specularColorMap,p.specularColorMapTransform)),g.specularIntensityMap&&(p.specularIntensityMap.value=g.specularIntensityMap,e(g.specularIntensityMap,p.specularIntensityMapTransform))}function m(p,g){g.matcap&&(p.matcap.value=g.matcap)}function y(p,g){let x=t.get(g).light;p.referencePosition.value.setFromMatrixPosition(x.matrixWorld),p.nearDistance.value=x.shadow.camera.near,p.farDistance.value=x.shadow.camera.far}return{refreshFogUniforms:n,refreshMaterialUniforms:s}}function VM(i,t,e,n){let s={},r={};function o(x,M){let v=M.program;n.uniformBlockBinding(x,v,s[x.id])}function a(x,M){let v=s[x.id];v===void 0&&(m(x),v=c(x),s[x.id]=v,x.addEventListener("dispose",p));let E=M.program;n.updateUBOMapping(x,E);let w=t.render.frame;r[x.id]!==w&&(l(x),r[x.id]=w)}function c(x){let M=i.createBuffer(),v=x.__size,E=x.usage;return i.bindBuffer(i.UNIFORM_BUFFER,M),i.bufferData(i.UNIFORM_BUFFER,v,E),i.bindBuffer(i.UNIFORM_BUFFER,null),M}function l(x){let M=s[x.id],v=x.uniforms,E=x.__cache;i.bindBuffer(i.UNIFORM_BUFFER,M);for(let w=0,_=v.length;w<_;w++){let b=v[w];if(Array.isArray(b))for(let P=0,C=b.length;P<C;P++)h(b[P],w,P,E);else h(b,w,0,E)}i.bindBuffer(i.UNIFORM_BUFFER,null)}function h(x,M,v,E){if(u(x,M,v,E)===!0){let w=x.__offset,_=x.value;if(Array.isArray(_)){let b=0;for(let P=0;P<_.length;P++){let C=_[P],L=y(C,!0);d(C,x.__data,b),b+=L.storage/Float32Array.BYTES_PER_ELEMENT}}else d(_,x.__data,0);i.bufferSubData(i.UNIFORM_BUFFER,w,x.__data)}}function d(x,M,v){typeof x=="number"||typeof x=="boolean"?M[v]=x:x.isMatrix3?(M[v]=x.elements[0],M[v+1]=x.elements[1],M[v+2]=x.elements[2],M[v+3]=0,M[v+4]=x.elements[3],M[v+5]=x.elements[4],M[v+6]=x.elements[5],M[v+7]=0,M[v+8]=x.elements[6],M[v+9]=x.elements[7],M[v+10]=x.elements[8],M[v+11]=0):ArrayBuffer.isView(x)?M.set(x.subarray(0,M.length-v),v):x.toArray(M,v)}function u(x,M,v,E){let w=x.value,_=M+"_"+v;if(Array.isArray(w)){E[_]===void 0&&(E[_]=[]);let b=E[_],P=!1;for(let C=0;C<w.length;C++)f(w[C],b,C)===!0&&(P=!0);return P}return f(w,E,_)}function f(x,M,v){if(M[v]===void 0)return typeof x=="number"||typeof x=="boolean"?M[v]=x:ArrayBuffer.isView(x)?M[v]=x.slice():M[v]=x.clone(),!0;{let E=M[v];if(typeof x=="number"||typeof x=="boolean"){if(E!==x)return M[v]=x,!0}else{if(ArrayBuffer.isView(x))return!0;if(E.equals(x)===!1)return E.copy(x),!0}}return!1}function m(x){let M=x.uniforms,v=0,E=16;for(let _=0,b=M.length;_<b;_++){let P=Array.isArray(M[_])?M[_]:[M[_]];for(let C=0,L=P.length;C<L;C++){let D=P[C],I=Array.isArray(D.value)?D.value:[D.value],A=Array.isArray(M[_])||Array.isArray(D.value),U=v;for(let B=0,$=I.length;B<$;B++){let z=I[B],V=y(z,A),Z=v%E,ct=Z%V.boundary,Tt=Z+ct;v+=ct,Tt!==0&&E-Tt<V.storage&&(v+=E-Tt),B===0&&(U=v),v+=V.storage}let O=D.type==="int"?Int32Array:D.type==="uint"?Uint32Array:Float32Array;D.__data=new O((v-U)/Float32Array.BYTES_PER_ELEMENT),D.__offset=U}}let w=v%E;return w>0&&(v+=E-w),x.__size=v,x.__cache={},this}function y(x,M){let v={boundary:0,storage:0};return typeof x=="number"||typeof x=="boolean"?(v.boundary=4,v.storage=4):x.isVector2?(v.boundary=8,v.storage=8):x.isVector3||x.isColor?(v.boundary=16,v.storage=12):x.isVector4?(v.boundary=16,v.storage=16):x.isMatrix3?(v.boundary=16,v.storage=48):x.isMatrix4?(v.boundary=16,v.storage=64):x.isTexture?Pt("WebGLRenderer: Texture samplers can not be part of an uniforms group."):ArrayBuffer.isView(x)?(v.boundary=16,v.storage=x.byteLength):Pt("WebGLRenderer: Unsupported uniform value type.",x),M===!0&&(v.boundary=16,v.storage=Math.ceil(v.storage/16)*16),v}function p(x){let M=x.target;M.removeEventListener("dispose",p),i.deleteBuffer(s[M.id]),delete s[M.id],delete r[M.id]}function g(){for(let x in s)i.deleteBuffer(s[x]);s={},r={}}return{bind:o,update:a,dispose:g}}function XM(){return vi===null&&(vi=new wr(WM,16,16,us,ci),vi.name="DFG_LUT",vi.minFilter=ke,vi.magFilter=ke,vi.wrapS=qn,vi.wrapT=qn,vi.generateMipmaps=!1,vi.needsUpdate=!0),vi}var cx,lx,hx,ux,dx,fx,px,mx,gx,xx,_x,yx,vx,Mx,bx,Sx,Tx,wx,Ex,Ax,Rx,Cx,Px,Ix,Lx,Dx,Nx,Fx,Ux,Ox,Bx,kx,zx,Hx,Gx,Vx,Wx,Xx,qx,Yx,Kx,Zx,$x,Jx,jx,Qx,t_,e_,n_,i_,s_,r_,o_,a_,c_,l_,h_,u_,d_,f_,p_,m_,g_,x_,__,y_,v_,M_,b_,S_,T_,w_,E_,A_,R_,C_,P_,I_,L_,D_,N_,F_,U_,O_,B_,k_,z_,H_,G_,V_,W_,X_,q_,Y_,K_,Z_,$_,J_,j_,Q_,ty,ey,ny,iy,sy,ry,oy,ay,cy,ly,hy,uy,dy,fy,py,my,gy,xy,_y,yy,vy,My,by,Sy,Ty,wy,Ey,Ay,Ry,Cy,Py,Iy,Ly,Dy,Ny,Fy,Uy,Oy,By,ky,zy,qt,vt,Mi,gl,Hy,am,Jo,kp,Yy,Ky,cm,lm,Zy,$y,Jy,zr,cv,hm,um,dm,fm,pm,mm,Vp,Wp,Xp,qp,Yp,Pu,Iu,Lu,Ru,kr,Jv,jv,$p,nM,xl,cM,hM,dM,pM,gM,yM,Nu,Fu,AM,IM,LM,DM,NM,rm,Zo,Cu,kM,zM,Uu,Ou,HM,gm,WM,vi,_l,Ml=_s(()=>{Au();Au();cx=`#ifdef USE_ALPHAHASH
	if ( diffuseColor.a < getAlphaHashThreshold( vPosition ) ) discard;
#endif`,lx=`#ifdef USE_ALPHAHASH
	const float ALPHA_HASH_SCALE = 0.05;
	float hash2D( vec2 value ) {
		return fract( 1.0e4 * sin( 17.0 * value.x + 0.1 * value.y ) * ( 0.1 + abs( sin( 13.0 * value.y + value.x ) ) ) );
	}
	float hash3D( vec3 value ) {
		return hash2D( vec2( hash2D( value.xy ), value.z ) );
	}
	float getAlphaHashThreshold( vec3 position ) {
		float maxDeriv = max(
			length( dFdx( position.xyz ) ),
			length( dFdy( position.xyz ) )
		);
		float pixScale = 1.0 / ( ALPHA_HASH_SCALE * maxDeriv );
		vec2 pixScales = vec2(
			exp2( floor( log2( pixScale ) ) ),
			exp2( ceil( log2( pixScale ) ) )
		);
		vec2 alpha = vec2(
			hash3D( floor( pixScales.x * position.xyz ) ),
			hash3D( floor( pixScales.y * position.xyz ) )
		);
		float lerpFactor = fract( log2( pixScale ) );
		float x = ( 1.0 - lerpFactor ) * alpha.x + lerpFactor * alpha.y;
		float a = min( lerpFactor, 1.0 - lerpFactor );
		vec3 cases = vec3(
			x * x / ( 2.0 * a * ( 1.0 - a ) ),
			( x - 0.5 * a ) / ( 1.0 - a ),
			1.0 - ( ( 1.0 - x ) * ( 1.0 - x ) / ( 2.0 * a * ( 1.0 - a ) ) )
		);
		float threshold = ( x < ( 1.0 - a ) )
			? ( ( x < a ) ? cases.x : cases.y )
			: cases.z;
		return clamp( threshold , 1.0e-6, 1.0 );
	}
#endif`,hx=`#ifdef USE_ALPHAMAP
	diffuseColor.a *= texture2D( alphaMap, vAlphaMapUv ).g;
#endif`,ux=`#ifdef USE_ALPHAMAP
	uniform sampler2D alphaMap;
#endif`,dx=`#ifdef USE_ALPHATEST
	#ifdef ALPHA_TO_COVERAGE
	diffuseColor.a = smoothstep( alphaTest, alphaTest + fwidth( diffuseColor.a ), diffuseColor.a );
	if ( diffuseColor.a == 0.0 ) discard;
	#else
	if ( diffuseColor.a < alphaTest ) discard;
	#endif
#endif`,fx=`#ifdef USE_ALPHATEST
	uniform float alphaTest;
#endif`,px=`#ifdef USE_AOMAP
	float ambientOcclusion = ( texture2D( aoMap, vAoMapUv ).r - 1.0 ) * aoMapIntensity + 1.0;
	reflectedLight.indirectDiffuse *= ambientOcclusion;
	#if defined( USE_CLEARCOAT ) 
		clearcoatSpecularIndirect *= ambientOcclusion;
	#endif
	#if defined( USE_SHEEN ) 
		sheenSpecularIndirect *= ambientOcclusion;
	#endif
	#if defined( USE_ENVMAP ) && defined( STANDARD )
		float dotNV = saturate( dot( geometryNormal, geometryViewDir ) );
		reflectedLight.indirectSpecular *= computeSpecularOcclusion( dotNV, ambientOcclusion, material.roughness );
	#endif
#endif`,mx=`#ifdef USE_AOMAP
	uniform sampler2D aoMap;
	uniform float aoMapIntensity;
#endif`,gx=`#ifdef USE_BATCHING
	#if ! defined( GL_ANGLE_multi_draw )
	#define gl_DrawID _gl_DrawID
	uniform int _gl_DrawID;
	#endif
	uniform highp sampler2D batchingTexture;
	uniform highp usampler2D batchingIdTexture;
	mat4 getBatchingMatrix( const in float i ) {
		int size = textureSize( batchingTexture, 0 ).x;
		int j = int( i ) * 4;
		int x = j % size;
		int y = j / size;
		vec4 v1 = texelFetch( batchingTexture, ivec2( x, y ), 0 );
		vec4 v2 = texelFetch( batchingTexture, ivec2( x + 1, y ), 0 );
		vec4 v3 = texelFetch( batchingTexture, ivec2( x + 2, y ), 0 );
		vec4 v4 = texelFetch( batchingTexture, ivec2( x + 3, y ), 0 );
		return mat4( v1, v2, v3, v4 );
	}
	float getIndirectIndex( const in int i ) {
		int size = textureSize( batchingIdTexture, 0 ).x;
		int x = i % size;
		int y = i / size;
		return float( texelFetch( batchingIdTexture, ivec2( x, y ), 0 ).r );
	}
#endif
#ifdef USE_BATCHING_COLOR
	uniform sampler2D batchingColorTexture;
	vec4 getBatchingColor( const in float i ) {
		int size = textureSize( batchingColorTexture, 0 ).x;
		int j = int( i );
		int x = j % size;
		int y = j / size;
		return texelFetch( batchingColorTexture, ivec2( x, y ), 0 );
	}
#endif`,xx=`#ifdef USE_BATCHING
	mat4 batchingMatrix = getBatchingMatrix( getIndirectIndex( gl_DrawID ) );
#endif`,_x=`vec3 transformed = vec3( position );
#ifdef USE_ALPHAHASH
	vPosition = vec3( position );
#endif`,yx=`vec3 objectNormal = vec3( normal );
#ifdef USE_TANGENT
	vec3 objectTangent = vec3( tangent.xyz );
#endif`,vx=`float G_BlinnPhong_Implicit( ) {
	return 0.25;
}
float D_BlinnPhong( const in float shininess, const in float dotNH ) {
	return RECIPROCAL_PI * ( shininess * 0.5 + 1.0 ) * pow( dotNH, shininess );
}
vec3 BRDF_BlinnPhong( const in vec3 lightDir, const in vec3 viewDir, const in vec3 normal, const in vec3 specularColor, const in float shininess ) {
	vec3 halfDir = normalize( lightDir + viewDir );
	float dotNH = saturate( dot( normal, halfDir ) );
	float dotVH = saturate( dot( viewDir, halfDir ) );
	vec3 F = F_Schlick( specularColor, 1.0, dotVH );
	float G = G_BlinnPhong_Implicit( );
	float D = D_BlinnPhong( shininess, dotNH );
	return F * ( G * D );
} // validated`,Mx=`#ifdef USE_IRIDESCENCE
	const mat3 XYZ_TO_REC709 = mat3(
		 3.2404542, -0.9692660,  0.0556434,
		-1.5371385,  1.8760108, -0.2040259,
		-0.4985314,  0.0415560,  1.0572252
	);
	vec3 Fresnel0ToIor( vec3 fresnel0 ) {
		vec3 sqrtF0 = sqrt( fresnel0 );
		return ( vec3( 1.0 ) + sqrtF0 ) / ( vec3( 1.0 ) - sqrtF0 );
	}
	vec3 IorToFresnel0( vec3 transmittedIor, float incidentIor ) {
		return pow2( ( transmittedIor - vec3( incidentIor ) ) / ( transmittedIor + vec3( incidentIor ) ) );
	}
	float IorToFresnel0( float transmittedIor, float incidentIor ) {
		return pow2( ( transmittedIor - incidentIor ) / ( transmittedIor + incidentIor ));
	}
	vec3 evalSensitivity( float OPD, vec3 shift ) {
		float phase = 2.0 * PI * OPD * 1.0e-9;
		vec3 val = vec3( 5.4856e-13, 4.4201e-13, 5.2481e-13 );
		vec3 pos = vec3( 1.6810e+06, 1.7953e+06, 2.2084e+06 );
		vec3 var = vec3( 4.3278e+09, 9.3046e+09, 6.6121e+09 );
		vec3 xyz = val * sqrt( 2.0 * PI * var ) * cos( pos * phase + shift ) * exp( - pow2( phase ) * var );
		xyz.x += 9.7470e-14 * sqrt( 2.0 * PI * 4.5282e+09 ) * cos( 2.2399e+06 * phase + shift[ 0 ] ) * exp( - 4.5282e+09 * pow2( phase ) );
		xyz /= 1.0685e-7;
		vec3 rgb = XYZ_TO_REC709 * xyz;
		return rgb;
	}
	vec3 evalIridescence( float outsideIOR, float eta2, float cosTheta1, float thinFilmThickness, vec3 baseF0 ) {
		vec3 I;
		float iridescenceIOR = mix( outsideIOR, eta2, smoothstep( 0.0, 0.03, thinFilmThickness ) );
		float sinTheta2Sq = pow2( outsideIOR / iridescenceIOR ) * ( 1.0 - pow2( cosTheta1 ) );
		float cosTheta2Sq = 1.0 - sinTheta2Sq;
		if ( cosTheta2Sq < 0.0 ) {
			return vec3( 1.0 );
		}
		float cosTheta2 = sqrt( cosTheta2Sq );
		float R0 = IorToFresnel0( iridescenceIOR, outsideIOR );
		float R12 = F_Schlick( R0, 1.0, cosTheta1 );
		float T121 = 1.0 - R12;
		float phi12 = 0.0;
		if ( iridescenceIOR < outsideIOR ) phi12 = PI;
		float phi21 = PI - phi12;
		vec3 baseIOR = Fresnel0ToIor( clamp( baseF0, 0.0, 0.9999 ) );		vec3 R1 = IorToFresnel0( baseIOR, iridescenceIOR );
		vec3 R23 = F_Schlick( R1, 1.0, cosTheta2 );
		vec3 phi23 = vec3( 0.0 );
		if ( baseIOR[ 0 ] < iridescenceIOR ) phi23[ 0 ] = PI;
		if ( baseIOR[ 1 ] < iridescenceIOR ) phi23[ 1 ] = PI;
		if ( baseIOR[ 2 ] < iridescenceIOR ) phi23[ 2 ] = PI;
		float OPD = 2.0 * iridescenceIOR * thinFilmThickness * cosTheta2;
		vec3 phi = vec3( phi21 ) + phi23;
		vec3 R123 = clamp( R12 * R23, 1e-5, 0.9999 );
		vec3 r123 = sqrt( R123 );
		vec3 Rs = pow2( T121 ) * R23 / ( vec3( 1.0 ) - R123 );
		vec3 C0 = R12 + Rs;
		I = C0;
		vec3 Cm = Rs - T121;
		for ( int m = 1; m <= 2; ++ m ) {
			Cm *= r123;
			vec3 Sm = 2.0 * evalSensitivity( float( m ) * OPD, float( m ) * phi );
			I += Cm * Sm;
		}
		return max( I, vec3( 0.0 ) );
	}
#endif`,bx=`#ifdef USE_BUMPMAP
	uniform sampler2D bumpMap;
	uniform float bumpScale;
	vec2 dHdxy_fwd() {
		vec2 dSTdx = dFdx( vBumpMapUv );
		vec2 dSTdy = dFdy( vBumpMapUv );
		float Hll = bumpScale * texture2D( bumpMap, vBumpMapUv ).x;
		float dBx = bumpScale * texture2D( bumpMap, vBumpMapUv + dSTdx ).x - Hll;
		float dBy = bumpScale * texture2D( bumpMap, vBumpMapUv + dSTdy ).x - Hll;
		return vec2( dBx, dBy );
	}
	vec3 perturbNormalArb( vec3 surf_pos, vec3 surf_norm, vec2 dHdxy, float faceDirection ) {
		vec3 vSigmaX = normalize( dFdx( surf_pos.xyz ) );
		vec3 vSigmaY = normalize( dFdy( surf_pos.xyz ) );
		vec3 vN = surf_norm;
		vec3 R1 = cross( vSigmaY, vN );
		vec3 R2 = cross( vN, vSigmaX );
		float fDet = dot( vSigmaX, R1 ) * faceDirection;
		vec3 vGrad = sign( fDet ) * ( dHdxy.x * R1 + dHdxy.y * R2 );
		return normalize( abs( fDet ) * surf_norm - vGrad );
	}
#endif`,Sx=`#if NUM_CLIPPING_PLANES > 0
	vec4 plane;
	#ifdef ALPHA_TO_COVERAGE
		float distanceToPlane, distanceGradient;
		float clipOpacity = 1.0;
		#pragma unroll_loop_start
		for ( int i = 0; i < UNION_CLIPPING_PLANES; i ++ ) {
			plane = clippingPlanes[ i ];
			distanceToPlane = - dot( vClipPosition, plane.xyz ) + plane.w;
			distanceGradient = fwidth( distanceToPlane ) / 2.0;
			clipOpacity *= smoothstep( - distanceGradient, distanceGradient, distanceToPlane );
			if ( clipOpacity == 0.0 ) discard;
		}
		#pragma unroll_loop_end
		#if UNION_CLIPPING_PLANES < NUM_CLIPPING_PLANES
			float unionClipOpacity = 1.0;
			#pragma unroll_loop_start
			for ( int i = UNION_CLIPPING_PLANES; i < NUM_CLIPPING_PLANES; i ++ ) {
				plane = clippingPlanes[ i ];
				distanceToPlane = - dot( vClipPosition, plane.xyz ) + plane.w;
				distanceGradient = fwidth( distanceToPlane ) / 2.0;
				unionClipOpacity *= 1.0 - smoothstep( - distanceGradient, distanceGradient, distanceToPlane );
			}
			#pragma unroll_loop_end
			clipOpacity *= 1.0 - unionClipOpacity;
		#endif
		diffuseColor.a *= clipOpacity;
		if ( diffuseColor.a == 0.0 ) discard;
	#else
		#pragma unroll_loop_start
		for ( int i = 0; i < UNION_CLIPPING_PLANES; i ++ ) {
			plane = clippingPlanes[ i ];
			if ( dot( vClipPosition, plane.xyz ) > plane.w ) discard;
		}
		#pragma unroll_loop_end
		#if UNION_CLIPPING_PLANES < NUM_CLIPPING_PLANES
			bool clipped = true;
			#pragma unroll_loop_start
			for ( int i = UNION_CLIPPING_PLANES; i < NUM_CLIPPING_PLANES; i ++ ) {
				plane = clippingPlanes[ i ];
				clipped = ( dot( vClipPosition, plane.xyz ) > plane.w ) && clipped;
			}
			#pragma unroll_loop_end
			if ( clipped ) discard;
		#endif
	#endif
#endif`,Tx=`#if NUM_CLIPPING_PLANES > 0
	varying vec3 vClipPosition;
	uniform vec4 clippingPlanes[ NUM_CLIPPING_PLANES ];
#endif`,wx=`#if NUM_CLIPPING_PLANES > 0
	varying vec3 vClipPosition;
#endif`,Ex=`#if NUM_CLIPPING_PLANES > 0
	vClipPosition = - mvPosition.xyz;
#endif`,Ax=`#if defined( USE_COLOR ) || defined( USE_COLOR_ALPHA )
	diffuseColor *= vColor;
#endif`,Rx=`#if defined( USE_COLOR ) || defined( USE_COLOR_ALPHA )
	varying vec4 vColor;
#endif`,Cx=`#if defined( USE_COLOR ) || defined( USE_COLOR_ALPHA ) || defined( USE_INSTANCING_COLOR ) || defined( USE_BATCHING_COLOR )
	varying vec4 vColor;
#endif`,Px=`#if defined( USE_COLOR ) || defined( USE_COLOR_ALPHA ) || defined( USE_INSTANCING_COLOR ) || defined( USE_BATCHING_COLOR )
	vColor = vec4( 1.0 );
#endif
#ifdef USE_COLOR_ALPHA
	vColor *= color;
#elif defined( USE_COLOR )
	vColor.rgb *= color;
#endif
#ifdef USE_INSTANCING_COLOR
	vColor.rgb *= instanceColor.rgb;
#endif
#ifdef USE_BATCHING_COLOR
	vColor *= getBatchingColor( getIndirectIndex( gl_DrawID ) );
#endif`,Ix=`#define PI 3.141592653589793
#define PI2 6.283185307179586
#define PI_HALF 1.5707963267948966
#define RECIPROCAL_PI 0.3183098861837907
#define RECIPROCAL_PI2 0.15915494309189535
#define EPSILON 1e-6
#ifndef saturate
#define saturate( a ) clamp( a, 0.0, 1.0 )
#endif
#define whiteComplement( a ) ( 1.0 - saturate( a ) )
float pow2( const in float x ) { return x*x; }
vec3 pow2( const in vec3 x ) { return x*x; }
float pow3( const in float x ) { return x*x*x; }
float pow4( const in float x ) { float x2 = x*x; return x2*x2; }
float max3( const in vec3 v ) { return max( max( v.x, v.y ), v.z ); }
float average( const in vec3 v ) { return dot( v, vec3( 0.3333333 ) ); }
highp float rand( const in vec2 uv ) {
	const highp float a = 12.9898, b = 78.233, c = 43758.5453;
	highp float dt = dot( uv.xy, vec2( a,b ) ), sn = mod( dt, PI );
	return fract( sin( sn ) * c );
}
#ifdef HIGH_PRECISION
	float precisionSafeLength( vec3 v ) { return length( v ); }
#else
	float precisionSafeLength( vec3 v ) {
		float maxComponent = max3( abs( v ) );
		return length( v / maxComponent ) * maxComponent;
	}
#endif
struct IncidentLight {
	vec3 color;
	vec3 direction;
	bool visible;
};
struct ReflectedLight {
	vec3 directDiffuse;
	vec3 directSpecular;
	vec3 indirectDiffuse;
	vec3 indirectSpecular;
};
#ifdef USE_ALPHAHASH
	varying vec3 vPosition;
#endif
vec3 transformDirection( in vec3 dir, in mat4 matrix ) {
	return normalize( ( matrix * vec4( dir, 0.0 ) ).xyz );
}
#define inverseTransformDirection transformDirectionByInverseViewMatrix
vec3 transformNormalByInverseViewMatrix( in vec3 normal, in mat4 viewMatrix ) {
	return normalize( ( vec4( normal, 0.0 ) * viewMatrix ).xyz );
}
vec3 transformDirectionByInverseViewMatrix( in vec3 dir, in mat4 viewMatrix ) {
	return normalize( ( vec4( dir, 0.0 ) * viewMatrix ).xyz );
}
bool isPerspectiveMatrix( mat4 m ) {
	return m[ 2 ][ 3 ] == - 1.0;
}
vec2 equirectUv( in vec3 dir ) {
	float u = atan( dir.z, dir.x ) * RECIPROCAL_PI2 + 0.5;
	float v = asin( clamp( dir.y, - 1.0, 1.0 ) ) * RECIPROCAL_PI + 0.5;
	return vec2( u, v );
}
vec3 BRDF_Lambert( const in vec3 diffuseColor ) {
	return RECIPROCAL_PI * diffuseColor;
}
vec3 F_Schlick( const in vec3 f0, const in float f90, const in float dotVH ) {
	float fresnel = exp2( ( - 5.55473 * dotVH - 6.98316 ) * dotVH );
	return f0 * ( 1.0 - fresnel ) + ( f90 * fresnel );
}
float F_Schlick( const in float f0, const in float f90, const in float dotVH ) {
	float fresnel = exp2( ( - 5.55473 * dotVH - 6.98316 ) * dotVH );
	return f0 * ( 1.0 - fresnel ) + ( f90 * fresnel );
} // validated`,Lx=`vec3 transformedNormal = objectNormal;
#ifdef USE_TANGENT
	vec3 transformedTangent = objectTangent;
#endif
#ifdef USE_BATCHING
	mat3 bm = mat3( batchingMatrix );
	transformedNormal /= vec3( dot( bm[ 0 ], bm[ 0 ] ), dot( bm[ 1 ], bm[ 1 ] ), dot( bm[ 2 ], bm[ 2 ] ) );
	transformedNormal = bm * transformedNormal;
	#ifdef USE_TANGENT
		transformedTangent = bm * transformedTangent;
	#endif
#endif
#ifdef USE_INSTANCING
	mat3 im = mat3( instanceMatrix );
	transformedNormal /= vec3( dot( im[ 0 ], im[ 0 ] ), dot( im[ 1 ], im[ 1 ] ), dot( im[ 2 ], im[ 2 ] ) );
	transformedNormal = im * transformedNormal;
	#ifdef USE_TANGENT
		transformedTangent = im * transformedTangent;
	#endif
#endif
transformedNormal = normalMatrix * transformedNormal;
#ifdef FLIP_SIDED
	transformedNormal = - transformedNormal;
#endif
#ifdef USE_TANGENT
	transformedTangent = ( modelViewMatrix * vec4( transformedTangent, 0.0 ) ).xyz;
#endif`,Dx=`#ifdef USE_DISPLACEMENTMAP
	uniform sampler2D displacementMap;
	uniform float displacementScale;
	uniform float displacementBias;
#endif`,Nx=`#ifdef USE_DISPLACEMENTMAP
	transformed += normalize( objectNormal ) * ( texture2D( displacementMap, vDisplacementMapUv ).x * displacementScale + displacementBias );
#endif`,Fx=`#ifdef USE_EMISSIVEMAP
	vec4 emissiveColor = texture2D( emissiveMap, vEmissiveMapUv );
	#ifdef DECODE_VIDEO_TEXTURE_EMISSIVE
		emissiveColor = sRGBTransferEOTF( emissiveColor );
	#endif
	totalEmissiveRadiance *= emissiveColor.rgb;
#endif`,Ux=`#ifdef USE_EMISSIVEMAP
	uniform sampler2D emissiveMap;
#endif`,Ox="gl_FragColor = linearToOutputTexel( gl_FragColor );",Bx=`vec4 LinearTransferOETF( in vec4 value ) {
	return value;
}
vec4 sRGBTransferEOTF( in vec4 value ) {
	return vec4( mix( pow( value.rgb * 0.9478672986 + vec3( 0.0521327014 ), vec3( 2.4 ) ), value.rgb * 0.0773993808, vec3( lessThanEqual( value.rgb, vec3( 0.04045 ) ) ) ), value.a );
}
vec4 sRGBTransferOETF( in vec4 value ) {
	return vec4( mix( pow( value.rgb, vec3( 0.41666 ) ) * 1.055 - vec3( 0.055 ), value.rgb * 12.92, vec3( lessThanEqual( value.rgb, vec3( 0.0031308 ) ) ) ), value.a );
}`,kx=`#ifdef USE_ENVMAP
	#ifdef ENV_WORLDPOS
		vec3 cameraToFrag;
		if ( isOrthographic ) {
			cameraToFrag = normalize( vec3( - viewMatrix[ 0 ][ 2 ], - viewMatrix[ 1 ][ 2 ], - viewMatrix[ 2 ][ 2 ] ) );
		} else {
			cameraToFrag = normalize( vWorldPosition - cameraPosition );
		}
		vec3 worldNormal = transformNormalByInverseViewMatrix( normal, viewMatrix );
		#ifdef ENVMAP_MODE_REFLECTION
			vec3 reflectVec = reflect( cameraToFrag, worldNormal );
		#else
			vec3 reflectVec = refract( cameraToFrag, worldNormal, refractionRatio );
		#endif
	#else
		vec3 reflectVec = vReflect;
	#endif
	#ifdef ENVMAP_TYPE_CUBE
		vec4 envColor = textureCube( envMap, envMapRotation * reflectVec );
		#ifdef ENVMAP_BLENDING_MULTIPLY
			outgoingLight = mix( outgoingLight, outgoingLight * envColor.xyz, specularStrength * reflectivity );
		#elif defined( ENVMAP_BLENDING_MIX )
			outgoingLight = mix( outgoingLight, envColor.xyz, specularStrength * reflectivity );
		#elif defined( ENVMAP_BLENDING_ADD )
			outgoingLight += envColor.xyz * specularStrength * reflectivity;
		#endif
	#endif
#endif`,zx=`#ifdef USE_ENVMAP
	uniform float envMapIntensity;
	uniform mat3 envMapRotation;
	uniform samplerCube envMap;
	#ifdef ENVMAP_TYPE_PMREM
		float roughnessToMip( const in float roughness ) {
			float r = clamp( roughness, 0.0, 1.0 );
			return ENVMAP_MAX_LOD * r * ( 2.0 - r );
		}
	#endif
#endif`,Hx=`#ifdef USE_ENVMAP
	uniform float reflectivity;
	#if defined( USE_BUMPMAP ) || defined( USE_NORMALMAP ) || defined( PHONG ) || defined( LAMBERT )
		#define ENV_WORLDPOS
	#endif
	#ifdef ENV_WORLDPOS
		varying vec3 vWorldPosition;
		uniform float refractionRatio;
	#else
		varying vec3 vReflect;
	#endif
#endif`,Gx=`#ifdef USE_ENVMAP
	#if defined( USE_BUMPMAP ) || defined( USE_NORMALMAP ) || defined( PHONG ) || defined( LAMBERT )
		#define ENV_WORLDPOS
	#endif
	#ifdef ENV_WORLDPOS
		
		varying vec3 vWorldPosition;
	#else
		varying vec3 vReflect;
		uniform float refractionRatio;
	#endif
#endif`,Vx=`#ifdef USE_ENVMAP
	#ifdef ENV_WORLDPOS
		vWorldPosition = worldPosition.xyz;
	#else
		vec3 cameraToVertex;
		if ( isOrthographic ) {
			cameraToVertex = normalize( vec3( - viewMatrix[ 0 ][ 2 ], - viewMatrix[ 1 ][ 2 ], - viewMatrix[ 2 ][ 2 ] ) );
		} else {
			cameraToVertex = normalize( worldPosition.xyz - cameraPosition );
		}
		vec3 worldNormal = transformNormalByInverseViewMatrix( transformedNormal, viewMatrix );
		#ifdef ENVMAP_MODE_REFLECTION
			vReflect = reflect( cameraToVertex, worldNormal );
		#else
			vReflect = refract( cameraToVertex, worldNormal, refractionRatio );
		#endif
	#endif
#endif`,Wx=`#ifdef USE_FOG
	vFogDepth = - mvPosition.z;
#endif`,Xx=`#ifdef USE_FOG
	varying float vFogDepth;
#endif`,qx=`#ifdef USE_FOG
	#ifdef FOG_EXP2
		float fogFactor = 1.0 - exp( - fogDensity * fogDensity * vFogDepth * vFogDepth );
	#else
		float fogFactor = smoothstep( fogNear, fogFar, vFogDepth );
	#endif
	gl_FragColor.rgb = mix( gl_FragColor.rgb, fogColor, fogFactor );
#endif`,Yx=`#ifdef USE_FOG
	uniform vec3 fogColor;
	varying float vFogDepth;
	#ifdef FOG_EXP2
		uniform float fogDensity;
	#else
		uniform float fogNear;
		uniform float fogFar;
	#endif
#endif`,Kx=`#ifdef USE_GRADIENTMAP
	uniform sampler2D gradientMap;
#endif
vec3 getGradientIrradiance( vec3 normal, vec3 lightDirection ) {
	float dotNL = dot( normal, lightDirection );
	vec2 coord = vec2( dotNL * 0.5 + 0.5, 0.0 );
	#ifdef USE_GRADIENTMAP
		return vec3( texture2D( gradientMap, coord ).r );
	#else
		vec2 fw = fwidth( coord ) * 0.5;
		return mix( vec3( 0.7 ), vec3( 1.0 ), smoothstep( 0.7 - fw.x, 0.7 + fw.x, coord.x ) );
	#endif
}`,Zx=`#ifdef USE_LIGHTMAP
	uniform sampler2D lightMap;
	uniform float lightMapIntensity;
#endif`,$x=`LambertMaterial material;
material.diffuseColor = diffuseColor.rgb;
material.specularStrength = specularStrength;`,Jx=`varying vec3 vViewPosition;
struct LambertMaterial {
	vec3 diffuseColor;
	float specularStrength;
};
void RE_Direct_Lambert( const in IncidentLight directLight, const in vec3 geometryPosition, const in vec3 geometryNormal, const in vec3 geometryViewDir, const in vec3 geometryClearcoatNormal, const in LambertMaterial material, inout ReflectedLight reflectedLight ) {
	float dotNL = saturate( dot( geometryNormal, directLight.direction ) );
	vec3 irradiance = dotNL * directLight.color;
	reflectedLight.directDiffuse += irradiance * BRDF_Lambert( material.diffuseColor );
}
void RE_IndirectDiffuse_Lambert( const in vec3 irradiance, const in vec3 geometryPosition, const in vec3 geometryNormal, const in vec3 geometryViewDir, const in vec3 geometryClearcoatNormal, const in LambertMaterial material, inout ReflectedLight reflectedLight ) {
	reflectedLight.indirectDiffuse += irradiance * BRDF_Lambert( material.diffuseColor );
}
#define RE_Direct				RE_Direct_Lambert
#define RE_IndirectDiffuse		RE_IndirectDiffuse_Lambert`,jx=`uniform bool receiveShadow;
uniform vec3 ambientLightColor;
#if defined( USE_LIGHT_PROBES )
	uniform vec3 lightProbe[ 9 ];
#endif
vec3 shGetIrradianceAt( in vec3 normal, in vec3 shCoefficients[ 9 ] ) {
	float x = normal.x, y = normal.y, z = normal.z;
	vec3 result = shCoefficients[ 0 ] * 0.886227;
	result += shCoefficients[ 1 ] * 2.0 * 0.511664 * y;
	result += shCoefficients[ 2 ] * 2.0 * 0.511664 * z;
	result += shCoefficients[ 3 ] * 2.0 * 0.511664 * x;
	result += shCoefficients[ 4 ] * 2.0 * 0.429043 * x * y;
	result += shCoefficients[ 5 ] * 2.0 * 0.429043 * y * z;
	result += shCoefficients[ 6 ] * ( 0.743125 * z * z - 0.247708 );
	result += shCoefficients[ 7 ] * 2.0 * 0.429043 * x * z;
	result += shCoefficients[ 8 ] * 0.429043 * ( x * x - y * y );
	return result;
}
vec3 getLightProbeIrradiance( const in vec3 lightProbe[ 9 ], const in vec3 normal ) {
	vec3 worldNormal = transformNormalByInverseViewMatrix( normal, viewMatrix );
	vec3 irradiance = shGetIrradianceAt( worldNormal, lightProbe );
	return irradiance;
}
vec3 getAmbientLightIrradiance( const in vec3 ambientLightColor ) {
	vec3 irradiance = ambientLightColor;
	return irradiance;
}
float getDistanceAttenuation( const in float lightDistance, const in float cutoffDistance, const in float decayExponent ) {
	float distanceFalloff = 1.0 / max( pow( lightDistance, decayExponent ), 0.01 );
	if ( cutoffDistance > 0.0 ) {
		distanceFalloff *= pow2( saturate( 1.0 - pow4( lightDistance / cutoffDistance ) ) );
	}
	return distanceFalloff;
}
float getSpotAttenuation( const in float coneCosine, const in float penumbraCosine, const in float angleCosine ) {
	return smoothstep( coneCosine, penumbraCosine, angleCosine );
}
#if NUM_SUN_LIGHTS > 0
	struct SunLight {
		vec3 direction;
		vec3 color;
	};
	uniform SunLight sunLights[ NUM_SUN_LIGHTS ];
	void getSunLightInfo( const in SunLight sunLight, out IncidentLight light ) {
		light.color = sunLight.color;
		light.direction = sunLight.direction;
		light.visible = true;
	}
#endif
#if NUM_DIR_LIGHTS > 0
	struct DirectionalLight {
		vec3 direction;
		vec3 color;
	};
	uniform DirectionalLight directionalLights[ NUM_DIR_LIGHTS ];
	void getDirectionalLightInfo( const in DirectionalLight directionalLight, out IncidentLight light ) {
		light.color = directionalLight.color;
		light.direction = directionalLight.direction;
		light.visible = true;
	}
#endif
#if NUM_POINT_LIGHTS > 0
	struct PointLight {
		vec3 position;
		vec3 color;
		float distance;
		float decay;
	};
	uniform PointLight pointLights[ NUM_POINT_LIGHTS ];
	void getPointLightInfo( const in PointLight pointLight, const in vec3 geometryPosition, out IncidentLight light ) {
		vec3 lVector = pointLight.position - geometryPosition;
		light.direction = normalize( lVector );
		float lightDistance = length( lVector );
		light.color = pointLight.color;
		light.color *= getDistanceAttenuation( lightDistance, pointLight.distance, pointLight.decay );
		light.visible = ( light.color != vec3( 0.0 ) );
	}
#endif
#if NUM_SPOT_LIGHTS > 0
	struct SpotLight {
		vec3 position;
		vec3 direction;
		vec3 color;
		float distance;
		float decay;
		float coneCos;
		float penumbraCos;
	};
	uniform SpotLight spotLights[ NUM_SPOT_LIGHTS ];
	void getSpotLightInfo( const in SpotLight spotLight, const in vec3 geometryPosition, out IncidentLight light ) {
		vec3 lVector = spotLight.position - geometryPosition;
		light.direction = normalize( lVector );
		float angleCos = dot( light.direction, spotLight.direction );
		float spotAttenuation = getSpotAttenuation( spotLight.coneCos, spotLight.penumbraCos, angleCos );
		if ( spotAttenuation > 0.0 ) {
			float lightDistance = length( lVector );
			light.color = spotLight.color * spotAttenuation;
			light.color *= getDistanceAttenuation( lightDistance, spotLight.distance, spotLight.decay );
			light.visible = ( light.color != vec3( 0.0 ) );
		} else {
			light.color = vec3( 0.0 );
			light.visible = false;
		}
	}
#endif
#if NUM_RECT_AREA_LIGHTS > 0
	struct RectAreaLight {
		vec3 color;
		vec3 position;
		vec3 halfWidth;
		vec3 halfHeight;
	};
	uniform sampler2D ltc_1;	uniform sampler2D ltc_2;
	uniform RectAreaLight rectAreaLights[ NUM_RECT_AREA_LIGHTS ];
#endif
#if NUM_HEMI_LIGHTS > 0
	struct HemisphereLight {
		vec3 direction;
		vec3 skyColor;
		vec3 groundColor;
	};
	uniform HemisphereLight hemisphereLights[ NUM_HEMI_LIGHTS ];
	vec3 getHemisphereLightIrradiance( const in HemisphereLight hemiLight, const in vec3 normal ) {
		float dotNL = dot( normal, hemiLight.direction );
		float hemiDiffuseWeight = 0.5 * dotNL + 0.5;
		vec3 irradiance = mix( hemiLight.groundColor, hemiLight.skyColor, hemiDiffuseWeight );
		return irradiance;
	}
#endif
#include <lightprobes_pars_fragment>`,Qx=`#ifdef USE_ENVMAP
	vec3 getIBLIrradiance( const in vec3 normal ) {
		#ifdef ENVMAP_TYPE_PMREM
			vec3 worldNormal = transformNormalByInverseViewMatrix( normal, viewMatrix );
			vec4 envMapColor = textureLod( envMap, envMapRotation * worldNormal, ENVMAP_MAX_LOD );
			return PI * envMapColor.rgb * envMapIntensity;
		#else
			return vec3( 0.0 );
		#endif
	}
	vec3 getIBLRadiance( const in vec3 viewDir, const in vec3 normal, const in float roughness ) {
		#ifdef ENVMAP_TYPE_PMREM
			vec3 reflectVec = reflect( - viewDir, normal );
			reflectVec = normalize( mix( reflectVec, normal, pow4( roughness ) ) );
			reflectVec = transformDirectionByInverseViewMatrix( reflectVec, viewMatrix );
			vec4 envMapColor = textureLod( envMap, envMapRotation * reflectVec, roughnessToMip( roughness ) );
			return envMapColor.rgb * envMapIntensity;
		#else
			return vec3( 0.0 );
		#endif
	}
	#ifdef USE_RETROREFLECTION
		vec3 getIBLRetroRadiance( const in vec3 viewDir, const in vec3 normal, const in float roughness ) {
			#ifdef ENVMAP_TYPE_PMREM
				vec3 retroVec = normalize( mix( viewDir, normal, pow4( roughness ) ) );
				retroVec = transformDirectionByInverseViewMatrix( retroVec, viewMatrix );
				vec4 envMapColor = textureLod( envMap, envMapRotation * retroVec, roughnessToMip( roughness ) );
				return envMapColor.rgb * envMapIntensity;
			#else
				return vec3( 0.0 );
			#endif
		}
	#endif
	#ifdef USE_ANISOTROPY
		vec3 getIBLAnisotropyRadiance( const in vec3 viewDir, const in vec3 normal, const in float roughness, const in vec3 bitangent, const in float anisotropy ) {
			#ifdef ENVMAP_TYPE_PMREM
				vec3 bentNormal = cross( bitangent, viewDir );
				bentNormal = normalize( cross( bentNormal, bitangent ) );
				bentNormal = normalize( mix( bentNormal, normal, pow2( pow2( 1.0 - anisotropy * ( 1.0 - roughness ) ) ) ) );
				return getIBLRadiance( viewDir, bentNormal, roughness );
			#else
				return vec3( 0.0 );
			#endif
		}
		#ifdef USE_RETROREFLECTION
			vec3 getIBLAnisotropyRetroRadiance( const in vec3 viewDir, const in vec3 normal, const in float roughness, const in vec3 bitangent, const in float anisotropy ) {
				#ifdef ENVMAP_TYPE_PMREM
					vec3 bentNormal = cross( bitangent, viewDir );
					bentNormal = normalize( cross( bentNormal, bitangent ) );
					bentNormal = normalize( mix( bentNormal, normal, pow2( pow2( 1.0 - anisotropy * ( 1.0 - roughness ) ) ) ) );
					return getIBLRetroRadiance( viewDir, bentNormal, roughness );
				#else
					return vec3( 0.0 );
				#endif
			}
		#endif
	#endif
#endif`,t_=`ToonMaterial material;
material.diffuseColor = diffuseColor.rgb;`,e_=`varying vec3 vViewPosition;
struct ToonMaterial {
	vec3 diffuseColor;
};
void RE_Direct_Toon( const in IncidentLight directLight, const in vec3 geometryPosition, const in vec3 geometryNormal, const in vec3 geometryViewDir, const in vec3 geometryClearcoatNormal, const in ToonMaterial material, inout ReflectedLight reflectedLight ) {
	vec3 irradiance = getGradientIrradiance( geometryNormal, directLight.direction ) * directLight.color;
	reflectedLight.directDiffuse += irradiance * BRDF_Lambert( material.diffuseColor );
}
void RE_IndirectDiffuse_Toon( const in vec3 irradiance, const in vec3 geometryPosition, const in vec3 geometryNormal, const in vec3 geometryViewDir, const in vec3 geometryClearcoatNormal, const in ToonMaterial material, inout ReflectedLight reflectedLight ) {
	reflectedLight.indirectDiffuse += irradiance * BRDF_Lambert( material.diffuseColor );
}
#define RE_Direct				RE_Direct_Toon
#define RE_IndirectDiffuse		RE_IndirectDiffuse_Toon`,n_=`BlinnPhongMaterial material;
material.diffuseColor = diffuseColor.rgb;
material.specularColor = specular;
material.specularShininess = shininess;
material.specularStrength = specularStrength;`,i_=`varying vec3 vViewPosition;
struct BlinnPhongMaterial {
	vec3 diffuseColor;
	vec3 specularColor;
	float specularShininess;
	float specularStrength;
};
void RE_Direct_BlinnPhong( const in IncidentLight directLight, const in vec3 geometryPosition, const in vec3 geometryNormal, const in vec3 geometryViewDir, const in vec3 geometryClearcoatNormal, const in BlinnPhongMaterial material, inout ReflectedLight reflectedLight ) {
	float dotNL = saturate( dot( geometryNormal, directLight.direction ) );
	vec3 irradiance = dotNL * directLight.color;
	reflectedLight.directDiffuse += irradiance * BRDF_Lambert( material.diffuseColor );
	reflectedLight.directSpecular += irradiance * BRDF_BlinnPhong( directLight.direction, geometryViewDir, geometryNormal, material.specularColor, material.specularShininess ) * material.specularStrength;
}
void RE_IndirectDiffuse_BlinnPhong( const in vec3 irradiance, const in vec3 geometryPosition, const in vec3 geometryNormal, const in vec3 geometryViewDir, const in vec3 geometryClearcoatNormal, const in BlinnPhongMaterial material, inout ReflectedLight reflectedLight ) {
	reflectedLight.indirectDiffuse += irradiance * BRDF_Lambert( material.diffuseColor );
}
#define RE_Direct				RE_Direct_BlinnPhong
#define RE_IndirectDiffuse		RE_IndirectDiffuse_BlinnPhong`,s_=`PhysicalMaterial material;
material.diffuseColor = diffuseColor.rgb;
material.diffuseContribution = diffuseColor.rgb * ( 1.0 - metalnessFactor );
material.metalness = metalnessFactor;
vec3 dxy = max( abs( dFdx( nonPerturbedNormal ) ), abs( dFdy( nonPerturbedNormal ) ) );
float geometryRoughness = max( max( dxy.x, dxy.y ), dxy.z );
material.roughness = max( roughnessFactor, 0.045 );
material.roughness += geometryRoughness;
material.roughness = min( material.roughness, 1.0 );
#ifdef USE_DIFFUSE_ROUGHNESS
	float diffuseRoughnessFactor = diffuseRoughness;
	#ifdef USE_DIFFUSE_ROUGHNESSMAP
		diffuseRoughnessFactor *= texture2D( diffuseRoughnessMap, vDiffuseRoughnessMapUv ).r;
	#endif
	material.diffuseRoughness = saturate( diffuseRoughnessFactor );
#endif
#ifdef IOR
	material.ior = ior;
	#ifdef USE_SPECULAR
		float specularIntensityFactor = specularIntensity;
		vec3 specularColorFactor = specularColor;
		#ifdef USE_SPECULAR_COLORMAP
			specularColorFactor *= texture2D( specularColorMap, vSpecularColorMapUv ).rgb;
		#endif
		#ifdef USE_SPECULAR_INTENSITYMAP
			specularIntensityFactor *= texture2D( specularIntensityMap, vSpecularIntensityMapUv ).a;
		#endif
		material.specularF90 = mix( specularIntensityFactor, 1.0, metalnessFactor );
	#else
		float specularIntensityFactor = 1.0;
		vec3 specularColorFactor = vec3( 1.0 );
		material.specularF90 = 1.0;
	#endif
	material.specularColor = min( pow2( ( material.ior - 1.0 ) / ( material.ior + 1.0 ) ) * specularColorFactor, vec3( 1.0 ) ) * specularIntensityFactor;
	material.specularColorBlended = mix( material.specularColor, diffuseColor.rgb, metalnessFactor );
#else
	material.specularColor = vec3( 0.04 );
	material.specularColorBlended = mix( material.specularColor, diffuseColor.rgb, metalnessFactor );
	material.specularF90 = 1.0;
#endif
#ifdef USE_CLEARCOAT
	material.clearcoat = clearcoat;
	material.clearcoatRoughness = clearcoatRoughness;
	material.clearcoatF0 = vec3( 0.04 );
	material.clearcoatF90 = 1.0;
	#ifdef USE_CLEARCOATMAP
		material.clearcoat *= texture2D( clearcoatMap, vClearcoatMapUv ).x;
	#endif
	#ifdef USE_CLEARCOAT_ROUGHNESSMAP
		material.clearcoatRoughness *= texture2D( clearcoatRoughnessMap, vClearcoatRoughnessMapUv ).y;
	#endif
	material.clearcoat = saturate( material.clearcoat );	material.clearcoatRoughness = max( material.clearcoatRoughness, 0.045 );
	material.clearcoatRoughness += geometryRoughness;
	material.clearcoatRoughness = min( material.clearcoatRoughness, 1.0 );
#endif
#ifdef USE_DISPERSION
	material.dispersion = dispersion;
#endif
#ifdef USE_RETROREFLECTION
	material.retroreflectivity = retroreflectivity;
#endif
#ifdef USE_IRIDESCENCE
	material.iridescence = iridescence;
	material.iridescenceIOR = iridescenceIOR;
	#ifdef USE_IRIDESCENCEMAP
		material.iridescence *= texture2D( iridescenceMap, vIridescenceMapUv ).r;
	#endif
	#ifdef USE_IRIDESCENCE_THICKNESSMAP
		material.iridescenceThickness = (iridescenceThicknessMaximum - iridescenceThicknessMinimum) * texture2D( iridescenceThicknessMap, vIridescenceThicknessMapUv ).g + iridescenceThicknessMinimum;
	#else
		material.iridescenceThickness = iridescenceThicknessMaximum;
	#endif
#endif
#ifdef USE_SHEEN
	material.sheenColor = sheenColor;
	#ifdef USE_SHEEN_COLORMAP
		material.sheenColor *= texture2D( sheenColorMap, vSheenColorMapUv ).rgb;
	#endif
	material.sheenRoughness = clamp( sheenRoughness, 0.0001, 1.0 );
	#ifdef USE_SHEEN_ROUGHNESSMAP
		material.sheenRoughness *= texture2D( sheenRoughnessMap, vSheenRoughnessMapUv ).a;
	#endif
#endif
#ifdef USE_ANISOTROPY
	#ifdef USE_ANISOTROPYMAP
		mat2 anisotropyMat = mat2( anisotropyVector.x, anisotropyVector.y, - anisotropyVector.y, anisotropyVector.x );
		vec3 anisotropyPolar = texture2D( anisotropyMap, vAnisotropyMapUv ).rgb;
		vec2 anisotropyV = anisotropyMat * normalize( 2.0 * anisotropyPolar.rg - vec2( 1.0 ) ) * anisotropyPolar.b;
	#else
		vec2 anisotropyV = anisotropyVector;
	#endif
	material.anisotropy = length( anisotropyV );
	if( material.anisotropy == 0.0 ) {
		anisotropyV = vec2( 1.0, 0.0 );
	} else {
		anisotropyV /= material.anisotropy;
		material.anisotropy = saturate( material.anisotropy );
	}
	material.alphaT = mix( pow2( material.roughness ), 1.0, pow2( material.anisotropy ) );
	material.anisotropyT = tbn[ 0 ] * anisotropyV.x + tbn[ 1 ] * anisotropyV.y;
	material.anisotropyB = tbn[ 1 ] * anisotropyV.x - tbn[ 0 ] * anisotropyV.y;
#endif`,r_=`uniform sampler2D dfgLUT;
struct PhysicalMaterial {
	vec3 diffuseColor;
	vec3 diffuseContribution;
	vec3 specularColor;
	vec3 specularColorBlended;
	float roughness;
	float metalness;
	float specularF90;
	float dispersion;
	vec2 dfg;
	vec3 multiScatteringCompensation;
	#ifdef USE_DIFFUSE_ROUGHNESS
		float diffuseRoughness;
	#endif
	#ifdef USE_RETROREFLECTION
		float retroreflectivity;
	#endif
	#ifdef USE_CLEARCOAT
		float clearcoat;
		float clearcoatRoughness;
		vec3 clearcoatF0;
		float clearcoatF90;
	#endif
	#ifdef USE_IRIDESCENCE
		float iridescence;
		float iridescenceIOR;
		float iridescenceThickness;
		vec3 iridescenceFresnel;
		vec3 iridescenceF0Dielectric;
		vec3 iridescenceF0Metallic;
	#endif
	#ifdef USE_SHEEN
		vec3 sheenColor;
		float sheenRoughness;
	#endif
	#ifdef IOR
		float ior;
	#endif
	#ifdef USE_TRANSMISSION
		float transmission;
		float transmissionAlpha;
		float thickness;
		float attenuationDistance;
		vec3 attenuationColor;
	#endif
	#ifdef USE_ANISOTROPY
		float anisotropy;
		float alphaT;
		vec3 anisotropyT;
		vec3 anisotropyB;
	#endif
};
vec3 clearcoatSpecularDirect = vec3( 0.0 );
vec3 clearcoatSpecularIndirect = vec3( 0.0 );
vec3 sheenSpecularDirect = vec3( 0.0 );
vec3 sheenSpecularIndirect = vec3(0.0 );
vec3 Schlick_to_F0( const in vec3 f, const in float f90, const in float dotVH ) {
    float x = clamp( 1.0 - dotVH, 0.0, 1.0 );
    float x2 = x * x;
    float x5 = clamp( x * x2 * x2, 0.0, 0.9999 );
    return ( f - vec3( f90 ) * x5 ) / ( 1.0 - x5 );
}
#ifdef USE_DIFFUSE_ROUGHNESS
	const float EON_EPSILON = 1e-7;
	float FON_DirectionalAlbedo( const in float mu, const in float roughness, const in float A ) {
		float muComp = 1.0 - mu;
		float gOverPi = muComp * ( 0.0571085289 + muComp * ( 0.491881867 + muComp * ( - 0.332181442 + muComp * 0.0714429953 ) ) );
		return A * ( 1.0 + roughness * gOverPi );
	}
	vec3 BRDF_EON( const in vec3 lightDir, const in vec3 viewDir, const in vec3 normal, const in vec3 diffuseColor, const in float roughness ) {
		vec3 rho = saturate( diffuseColor );
		if ( roughness <= EON_EPSILON ) return BRDF_Lambert( rho );
		float dotNL = saturate( dot( normal, lightDir ) );
		float dotNV = saturate( dot( normal, viewDir ) );
		float s = dot( lightDir, viewDir ) - dotNL * dotNV;
		float sOverT = ( s > 0.0 ) ? s / max( max( dotNL, dotNV ), EON_EPSILON ) : s;
		float A = 1.0 / ( 1.0 + ( 0.5 - 2.0 / ( 3.0 * PI ) ) * roughness );
		vec3 singleScatter = rho * RECIPROCAL_PI * A * ( 1.0 + roughness * sOverT );
		float averageAlbedo = A * ( 1.0 + ( 2.0 / 3.0 - 28.0 / ( 15.0 * PI ) ) * roughness );
		float albedoV = FON_DirectionalAlbedo( dotNV, roughness, A );
		float albedoL = FON_DirectionalAlbedo( dotNL, roughness, A );
		vec3 rhoMultiScatter = rho * rho * averageAlbedo / max( vec3( EON_EPSILON ), vec3( 1.0 ) - rho * ( 1.0 - averageAlbedo ) );
		vec3 multiScatter = rhoMultiScatter * RECIPROCAL_PI
			* max( EON_EPSILON, 1.0 - albedoV )
			* max( EON_EPSILON, 1.0 - albedoL )
			/ max( EON_EPSILON, 1.0 - averageAlbedo );
		return singleScatter + multiScatter;
	}
	vec3 EON_DirectionalAlbedo( const in vec3 diffuseColor, const in float roughness, const in float dotNV ) {
		vec3 rho = saturate( diffuseColor );
		if ( roughness <= EON_EPSILON ) return rho;
		float A = 1.0 / ( 1.0 + ( 0.5 - 2.0 / ( 3.0 * PI ) ) * roughness );
		float directionalAlbedo = FON_DirectionalAlbedo( dotNV, roughness, A );
		float averageAlbedo = A * ( 1.0 + ( 2.0 / 3.0 - 28.0 / ( 15.0 * PI ) ) * roughness );
		vec3 rhoMultiScatter = rho * rho * averageAlbedo / max( vec3( EON_EPSILON ), vec3( 1.0 ) - rho * ( 1.0 - averageAlbedo ) );
		return rho * directionalAlbedo + rhoMultiScatter * ( 1.0 - directionalAlbedo );
	}
#endif
float V_GGX_SmithCorrelated( const in float alpha, const in float dotNL, const in float dotNV ) {
	float a2 = pow2( alpha );
	float gv = dotNL * sqrt( a2 + ( 1.0 - a2 ) * pow2( dotNV ) );
	float gl = dotNV * sqrt( a2 + ( 1.0 - a2 ) * pow2( dotNL ) );
	return 0.5 / max( gv + gl, EPSILON );
}
float D_GGX( const in float alpha, const in float dotNH ) {
	float a2 = pow2( alpha );
	float denom = pow2( dotNH ) * ( a2 - 1.0 ) + 1.0;
	return RECIPROCAL_PI * a2 / pow2( denom );
}
#ifdef USE_ANISOTROPY
	float V_GGX_SmithCorrelated_Anisotropic( const in float alphaT, const in float alphaB, const in float dotTV, const in float dotBV, const in float dotTL, const in float dotBL, const in float dotNV, const in float dotNL ) {
		float gv = dotNL * length( vec3( alphaT * dotTV, alphaB * dotBV, dotNV ) );
		float gl = dotNV * length( vec3( alphaT * dotTL, alphaB * dotBL, dotNL ) );
		return 0.5 / max( gv + gl, EPSILON );
	}
	float D_GGX_Anisotropic( const in float alphaT, const in float alphaB, const in float dotNH, const in float dotTH, const in float dotBH ) {
		float a2 = alphaT * alphaB;
		highp vec3 v = vec3( alphaB * dotTH, alphaT * dotBH, a2 * dotNH );
		highp float v2 = dot( v, v );
		float w2 = a2 / v2;
		return RECIPROCAL_PI * a2 * pow2 ( w2 );
	}
#endif
#ifdef USE_CLEARCOAT
	vec3 BRDF_GGX_Clearcoat( const in vec3 lightDir, const in vec3 viewDir, const in vec3 normal, const in PhysicalMaterial material) {
		vec3 f0 = material.clearcoatF0;
		float f90 = material.clearcoatF90;
		float roughness = max( material.clearcoatRoughness, 0.045 );
		float alpha = pow2( roughness );
		vec3 halfDir = normalize( lightDir + viewDir );
		float dotNL = saturate( dot( normal, lightDir ) );
		float dotNV = saturate( dot( normal, viewDir ) );
		float dotNH = saturate( dot( normal, halfDir ) );
		float dotVH = saturate( dot( viewDir, halfDir ) );
		vec3 F = F_Schlick( f0, f90, dotVH );
		float V = V_GGX_SmithCorrelated( alpha, dotNL, dotNV );
		float D = D_GGX( alpha, dotNH );
		return F * ( V * D );
	}
#endif
vec3 BRDF_GGX( const in vec3 lightDir, const in vec3 viewDir, const in vec3 normal, const in PhysicalMaterial material ) {
	vec3 f0 = material.specularColorBlended;
	float f90 = material.specularF90;
	float roughness = max( material.roughness, 0.045 );
	float alpha = pow2( roughness );
	vec3 halfDir = normalize( lightDir + viewDir );
	float dotNL = saturate( dot( normal, lightDir ) );
	float dotNV = saturate( dot( normal, viewDir ) );
	float dotNH = saturate( dot( normal, halfDir ) );
	float dotVH = saturate( dot( viewDir, halfDir ) );
	vec3 F = F_Schlick( f0, f90, dotVH );
	#ifdef USE_IRIDESCENCE
		F = mix( F, material.iridescenceFresnel, material.iridescence );
	#endif
	#ifdef USE_ANISOTROPY
		float dotTL = dot( material.anisotropyT, lightDir );
		float dotTV = dot( material.anisotropyT, viewDir );
		float dotTH = dot( material.anisotropyT, halfDir );
		float dotBL = dot( material.anisotropyB, lightDir );
		float dotBV = dot( material.anisotropyB, viewDir );
		float dotBH = dot( material.anisotropyB, halfDir );
		float alphaT = max( material.alphaT, alpha );
		float V = V_GGX_SmithCorrelated_Anisotropic( alphaT, alpha, dotTV, dotBV, dotTL, dotBL, dotNV, dotNL );
		float D = D_GGX_Anisotropic( alphaT, alpha, dotNH, dotTH, dotBH );
	#else
		float V = V_GGX_SmithCorrelated( alpha, dotNL, dotNV );
		float D = D_GGX( alpha, dotNH );
	#endif
	return F * ( V * D );
}
vec2 LTC_Uv( const in vec3 N, const in vec3 V, const in float roughness ) {
	const float LUT_SIZE = 64.0;
	const float LUT_SCALE = ( LUT_SIZE - 1.0 ) / LUT_SIZE;
	const float LUT_BIAS = 0.5 / LUT_SIZE;
	float dotNV = saturate( dot( N, V ) );
	vec2 uv = vec2( roughness, sqrt( 1.0 - dotNV ) );
	uv = uv * LUT_SCALE + LUT_BIAS;
	return uv;
}
float LTC_ClippedSphereFormFactor( const in vec3 f ) {
	float l = length( f );
	return max( ( l * l + f.z ) / ( l + 1.0 ), 0.0 );
}
vec3 LTC_EdgeVectorFormFactor( const in vec3 v1, const in vec3 v2 ) {
	float x = dot( v1, v2 );
	float y = abs( x );
	float a = 0.8543985 + ( 0.4965155 + 0.0145206 * y ) * y;
	float b = 3.4175940 + ( 4.1616724 + y ) * y;
	float v = a / b;
	float theta_sintheta = ( x > 0.0 ) ? v : 0.5 * inversesqrt( max( 1.0 - x * x, 1e-7 ) ) - v;
	return cross( v1, v2 ) * theta_sintheta;
}
vec3 LTC_Evaluate( const in vec3 N, const in vec3 V, const in vec3 P, const in mat3 mInv, const in vec3 rectCoords[ 4 ] ) {
	vec3 v1 = rectCoords[ 1 ] - rectCoords[ 0 ];
	vec3 v2 = rectCoords[ 3 ] - rectCoords[ 0 ];
	vec3 lightNormal = cross( v1, v2 );
	if( dot( lightNormal, P - rectCoords[ 0 ] ) < 0.0 ) return vec3( 0.0 );
	vec3 T1, T2;
	T1 = normalize( V - N * dot( V, N ) );
	T2 = - cross( N, T1 );
	mat3 mat = mInv * transpose( mat3( T1, T2, N ) );
	vec3 coords[ 4 ];
	coords[ 0 ] = mat * ( rectCoords[ 0 ] - P );
	coords[ 1 ] = mat * ( rectCoords[ 1 ] - P );
	coords[ 2 ] = mat * ( rectCoords[ 2 ] - P );
	coords[ 3 ] = mat * ( rectCoords[ 3 ] - P );
	coords[ 0 ] = normalize( coords[ 0 ] );
	coords[ 1 ] = normalize( coords[ 1 ] );
	coords[ 2 ] = normalize( coords[ 2 ] );
	coords[ 3 ] = normalize( coords[ 3 ] );
	vec3 vectorFormFactor = vec3( 0.0 );
	vectorFormFactor += LTC_EdgeVectorFormFactor( coords[ 0 ], coords[ 1 ] );
	vectorFormFactor += LTC_EdgeVectorFormFactor( coords[ 1 ], coords[ 2 ] );
	vectorFormFactor += LTC_EdgeVectorFormFactor( coords[ 2 ], coords[ 3 ] );
	vectorFormFactor += LTC_EdgeVectorFormFactor( coords[ 3 ], coords[ 0 ] );
	float result = LTC_ClippedSphereFormFactor( vectorFormFactor );
	return vec3( result );
}
#if defined( USE_SHEEN )
float D_Charlie( float roughness, float dotNH ) {
	float alpha = pow2( roughness );
	float invAlpha = 1.0 / alpha;
	float cos2h = dotNH * dotNH;
	float sin2h = max( 1.0 - cos2h, 0.0078125 );
	return ( 2.0 + invAlpha ) * pow( sin2h, invAlpha * 0.5 ) / ( 2.0 * PI );
}
float V_Neubelt( float dotNV, float dotNL ) {
	return saturate( 1.0 / ( 4.0 * ( dotNL + dotNV - dotNL * dotNV ) ) );
}
vec3 BRDF_Sheen( const in vec3 lightDir, const in vec3 viewDir, const in vec3 normal, vec3 sheenColor, const in float sheenRoughness ) {
	vec3 halfDir = normalize( lightDir + viewDir );
	float dotNL = saturate( dot( normal, lightDir ) );
	float dotNV = saturate( dot( normal, viewDir ) );
	float dotNH = saturate( dot( normal, halfDir ) );
	float D = D_Charlie( sheenRoughness, dotNH );
	float V = V_Neubelt( dotNV, dotNL );
	return sheenColor * ( D * V );
}
#endif
float IBLSheenBRDF( const in vec3 normal, const in vec3 viewDir, const in float roughness ) {
	float dotNV = saturate( dot( normal, viewDir ) );
	float r2 = roughness * roughness;
	float rInv = 1.0 / ( roughness + 0.1 );
	float a = -1.9362 + 1.0678 * roughness + 0.4573 * r2 - 0.8469 * rInv;
	float b = -0.6014 + 0.5538 * roughness - 0.4670 * r2 - 0.1255 * rInv;
	float DG = exp( a * dotNV + b );
	return saturate( DG );
}
vec3 EnvironmentBRDF( const in vec3 normal, const in vec3 viewDir, const in vec3 specularColor, const in float specularF90, const in float roughness ) {
	float dotNV = saturate( dot( normal, viewDir ) );
	vec2 fab = texture2D( dfgLUT, vec2( roughness, dotNV ) ).rg;
	return specularColor * fab.x + specularF90 * fab.y;
}
#ifdef USE_IRIDESCENCE
void computeMultiscatteringIridescence( const in vec2 fab, const in vec3 specularColor, const in float specularF90, const in float iridescence, const in vec3 iridescenceF0, inout vec3 singleScatter, inout vec3 multiScatter ) {
#else
void computeMultiscattering( const in vec2 fab, const in vec3 specularColor, const in float specularF90, inout vec3 singleScatter, inout vec3 multiScatter ) {
#endif
	#ifdef USE_IRIDESCENCE
		vec3 Fr = mix( specularColor, iridescenceF0, iridescence );
	#else
		vec3 Fr = specularColor;
	#endif
	vec3 FssEss = Fr * fab.x + specularF90 * fab.y;
	float Ess = fab.x + fab.y;
	float Ems = 1.0 - Ess;
	vec3 Favg = Fr + ( 1.0 - Fr ) * 0.047619;	vec3 Fms = FssEss * Favg / ( 1.0 - Ems * Favg );
	singleScatter += FssEss;
	multiScatter += Fms * Ems;
}
#if NUM_RECT_AREA_LIGHTS > 0
	void RE_Direct_RectArea_Physical( const in RectAreaLight rectAreaLight, const in vec3 geometryPosition, const in vec3 geometryNormal, const in vec3 geometryViewDir, const in vec3 geometryClearcoatNormal, const in PhysicalMaterial material, inout ReflectedLight reflectedLight ) {
		vec3 normal = geometryNormal;
		vec3 viewDir = geometryViewDir;
		vec3 position = geometryPosition;
		vec3 lightPos = rectAreaLight.position;
		vec3 halfWidth = rectAreaLight.halfWidth;
		vec3 halfHeight = rectAreaLight.halfHeight;
		vec3 lightColor = rectAreaLight.color;
		float roughness = material.roughness;
		vec3 rectCoords[ 4 ];
		rectCoords[ 0 ] = lightPos + halfWidth - halfHeight;		rectCoords[ 1 ] = lightPos - halfWidth - halfHeight;
		rectCoords[ 2 ] = lightPos - halfWidth + halfHeight;
		rectCoords[ 3 ] = lightPos + halfWidth + halfHeight;
		vec2 uv = LTC_Uv( normal, viewDir, roughness );
		vec4 t1 = texture2D( ltc_1, uv );
		vec4 t2 = texture2D( ltc_2, uv );
		mat3 mInv = mat3(
			vec3( t1.x, 0, t1.y ),
			vec3(    0, 1,    0 ),
			vec3( t1.z, 0, t1.w )
		);
		vec3 fresnel = ( material.specularColorBlended * t2.x + ( material.specularF90 - material.specularColorBlended ) * t2.y );
		reflectedLight.directSpecular += lightColor * fresnel * LTC_Evaluate( normal, viewDir, position, mInv, rectCoords );
		reflectedLight.directDiffuse += lightColor * material.diffuseContribution * LTC_Evaluate( normal, viewDir, position, mat3( 1.0 ), rectCoords );
		#ifdef USE_CLEARCOAT
			vec3 Ncc = geometryClearcoatNormal;
			vec2 uvClearcoat = LTC_Uv( Ncc, viewDir, material.clearcoatRoughness );
			vec4 t1Clearcoat = texture2D( ltc_1, uvClearcoat );
			vec4 t2Clearcoat = texture2D( ltc_2, uvClearcoat );
			mat3 mInvClearcoat = mat3(
				vec3( t1Clearcoat.x, 0, t1Clearcoat.y ),
				vec3(             0, 1,             0 ),
				vec3( t1Clearcoat.z, 0, t1Clearcoat.w )
			);
			vec3 fresnelClearcoat = material.clearcoatF0 * t2Clearcoat.x + ( material.clearcoatF90 - material.clearcoatF0 ) * t2Clearcoat.y;
			clearcoatSpecularDirect += lightColor * fresnelClearcoat * LTC_Evaluate( Ncc, viewDir, position, mInvClearcoat, rectCoords );
		#endif
	}
#endif
void RE_Direct_Physical( const in IncidentLight directLight, const in vec3 geometryPosition, const in vec3 geometryNormal, const in vec3 geometryViewDir, const in vec3 geometryClearcoatNormal, const in PhysicalMaterial material, inout ReflectedLight reflectedLight ) {
	float dotNL = saturate( dot( geometryNormal, directLight.direction ) );
	vec3 irradiance = dotNL * directLight.color;
	#ifdef USE_CLEARCOAT
		float dotNLcc = saturate( dot( geometryClearcoatNormal, directLight.direction ) );
		vec3 ccIrradiance = dotNLcc * directLight.color;
		clearcoatSpecularDirect += ccIrradiance * BRDF_GGX_Clearcoat( directLight.direction, geometryViewDir, geometryClearcoatNormal, material );
	#endif
	#ifdef USE_SHEEN
 
 		sheenSpecularDirect += irradiance * BRDF_Sheen( directLight.direction, geometryViewDir, geometryNormal, material.sheenColor, material.sheenRoughness );
 
 		float sheenAlbedoV = IBLSheenBRDF( geometryNormal, geometryViewDir, material.sheenRoughness );
 		float sheenAlbedoL = IBLSheenBRDF( geometryNormal, directLight.direction, material.sheenRoughness );
 
 		float sheenEnergyComp = 1.0 - max3( material.sheenColor ) * max( sheenAlbedoV, sheenAlbedoL );
 
 		irradiance *= sheenEnergyComp;
 
 	#endif
	vec3 specularBRDF = BRDF_GGX( directLight.direction, geometryViewDir, geometryNormal, material );
	#ifdef USE_RETROREFLECTION
		vec3 retroViewDir = reflect( - geometryViewDir, geometryNormal );
		vec3 retroSpecularBRDF = BRDF_GGX( directLight.direction, retroViewDir, geometryNormal, material );
		specularBRDF = mix( specularBRDF, retroSpecularBRDF, saturate( material.retroreflectivity ) );
	#endif
	reflectedLight.directSpecular += irradiance * specularBRDF * material.multiScatteringCompensation;
	vec3 halfDir = normalize( directLight.direction + geometryViewDir );
	float dotVH = saturate( dot( geometryViewDir, halfDir ) );
	vec3 F = F_Schlick( material.specularColor, material.specularF90, dotVH );
	#ifdef USE_RETROREFLECTION
		vec3 retroHalfDir = normalize( directLight.direction + retroViewDir );
		float dotRetroVH = saturate( dot( retroViewDir, retroHalfDir ) );
		vec3 retroF = F_Schlick( material.specularColor, material.specularF90, dotRetroVH );
		F = mix( F, retroF, saturate( material.retroreflectivity ) );
	#endif
	#ifdef USE_DIFFUSE_ROUGHNESS
		vec3 diffuseBRDF = BRDF_EON( directLight.direction, geometryViewDir, geometryNormal, material.diffuseColor, material.diffuseRoughness ) * ( 1.0 - material.metalness );
	#else
		vec3 diffuseBRDF = BRDF_Lambert( material.diffuseContribution );
	#endif
	reflectedLight.directDiffuse += irradiance * diffuseBRDF * ( 1.0 - F );
}
void RE_IndirectDiffuse_Physical( const in vec3 irradiance, const in vec3 geometryPosition, const in vec3 geometryNormal, const in vec3 geometryViewDir, const in vec3 geometryClearcoatNormal, const in PhysicalMaterial material, inout ReflectedLight reflectedLight ) {
	vec3 singleScattering = vec3( 0.0 );
	vec3 multiScattering = vec3( 0.0 );
	#ifdef USE_IRIDESCENCE
		computeMultiscatteringIridescence( material.dfg, material.specularColor, material.specularF90, material.iridescence, material.iridescenceF0Dielectric, singleScattering, multiScattering );
	#else
		computeMultiscattering( material.dfg, material.specularColor, material.specularF90, singleScattering, multiScattering );
	#endif
	#ifdef USE_DIFFUSE_ROUGHNESS
		float dotNV = saturate( dot( geometryNormal, geometryViewDir ) );
		vec3 diffuseAlbedo = EON_DirectionalAlbedo( material.diffuseColor, material.diffuseRoughness, dotNV ) * ( 1.0 - material.metalness );
		vec3 diffuse = irradiance * RECIPROCAL_PI * diffuseAlbedo * ( 1.0 - singleScattering - multiScattering );
	#else
		vec3 diffuse = irradiance * BRDF_Lambert( material.diffuseContribution ) * ( 1.0 - singleScattering - multiScattering );
	#endif
	#ifdef USE_SHEEN
		float sheenAlbedo = IBLSheenBRDF( geometryNormal, geometryViewDir, material.sheenRoughness );
		sheenSpecularIndirect += irradiance * material.sheenColor * sheenAlbedo * RECIPROCAL_PI;
		float sheenEnergyComp = 1.0 - max3( material.sheenColor ) * sheenAlbedo;
		diffuse *= sheenEnergyComp;
	#endif
	reflectedLight.indirectDiffuse += diffuse;
}
void RE_IndirectSpecular_Physical( const in vec3 radiance, const in vec3 irradiance, const in vec3 clearcoatRadiance, const in vec3 geometryPosition, const in vec3 geometryNormal, const in vec3 geometryViewDir, const in vec3 geometryClearcoatNormal, const in PhysicalMaterial material, inout ReflectedLight reflectedLight) {
	#ifdef USE_CLEARCOAT
		clearcoatSpecularIndirect += clearcoatRadiance * EnvironmentBRDF( geometryClearcoatNormal, geometryViewDir, material.clearcoatF0, material.clearcoatF90, material.clearcoatRoughness );
	#endif
	#ifdef USE_SHEEN
		sheenSpecularIndirect += irradiance * material.sheenColor * IBLSheenBRDF( geometryNormal, geometryViewDir, material.sheenRoughness ) * RECIPROCAL_PI;
 	#endif
	vec3 singleScatteringDielectric = vec3( 0.0 );
	vec3 multiScatteringDielectric = vec3( 0.0 );
	vec3 singleScatteringMetallic = vec3( 0.0 );
	vec3 multiScatteringMetallic = vec3( 0.0 );
	#ifdef USE_IRIDESCENCE
		computeMultiscatteringIridescence( material.dfg, material.specularColor, material.specularF90, material.iridescence, material.iridescenceF0Dielectric, singleScatteringDielectric, multiScatteringDielectric );
		computeMultiscatteringIridescence( material.dfg, material.diffuseColor, material.specularF90, material.iridescence, material.iridescenceF0Metallic, singleScatteringMetallic, multiScatteringMetallic );
	#else
		computeMultiscattering( material.dfg, material.specularColor, material.specularF90, singleScatteringDielectric, multiScatteringDielectric );
		computeMultiscattering( material.dfg, material.diffuseColor, material.specularF90, singleScatteringMetallic, multiScatteringMetallic );
	#endif
	vec3 singleScattering = mix( singleScatteringDielectric, singleScatteringMetallic, material.metalness );
	vec3 multiScattering = mix( multiScatteringDielectric, multiScatteringMetallic, material.metalness );
	vec3 totalScatteringDielectric = singleScatteringDielectric + multiScatteringDielectric;
	#ifdef USE_DIFFUSE_ROUGHNESS
		float dotNV = saturate( dot( geometryNormal, geometryViewDir ) );
		vec3 diffuse = EON_DirectionalAlbedo( material.diffuseColor, material.diffuseRoughness, dotNV ) * ( 1.0 - material.metalness ) * ( 1.0 - totalScatteringDielectric );
	#else
		vec3 diffuse = material.diffuseContribution * ( 1.0 - totalScatteringDielectric );
	#endif
	vec3 cosineWeightedIrradiance = irradiance * RECIPROCAL_PI;
	vec3 indirectSpecular = radiance * singleScattering;
	indirectSpecular += multiScattering * cosineWeightedIrradiance;
	vec3 indirectDiffuse = diffuse * cosineWeightedIrradiance;
	#ifdef USE_SHEEN
		float sheenAlbedo = IBLSheenBRDF( geometryNormal, geometryViewDir, material.sheenRoughness );
		float sheenEnergyComp = 1.0 - max3( material.sheenColor ) * sheenAlbedo;
		indirectSpecular *= sheenEnergyComp;
		indirectDiffuse *= sheenEnergyComp;
	#endif
	reflectedLight.indirectSpecular += indirectSpecular;
	reflectedLight.indirectDiffuse += indirectDiffuse;
}
#define RE_Direct				RE_Direct_Physical
#define RE_Direct_RectArea		RE_Direct_RectArea_Physical
#define RE_IndirectDiffuse		RE_IndirectDiffuse_Physical
#define RE_IndirectSpecular		RE_IndirectSpecular_Physical
float computeSpecularOcclusion( const in float dotNV, const in float ambientOcclusion, const in float roughness ) {
	return saturate( pow( dotNV + ambientOcclusion, exp2( - 16.0 * roughness - 1.0 ) ) - 1.0 + ambientOcclusion );
}`,o_=`
vec3 geometryPosition = - vViewPosition;
vec3 geometryNormal = normal;
vec3 geometryViewDir = ( isOrthographic ) ? vec3( 0, 0, 1 ) : normalize( vViewPosition );
vec3 geometryClearcoatNormal = vec3( 0.0 );
#ifdef USE_CLEARCOAT
	geometryClearcoatNormal = clearcoatNormal;
#endif
#ifdef USE_IRIDESCENCE
	float dotNVi = saturate( dot( normal, geometryViewDir ) );
	if ( material.iridescenceThickness == 0.0 ) {
		material.iridescence = 0.0;
	} else {
		material.iridescence = saturate( material.iridescence );
	}
	if ( material.iridescence > 0.0 ) {
		vec3 iridescenceFresnelDielectric = evalIridescence( 1.0, material.iridescenceIOR, dotNVi, material.iridescenceThickness, material.specularColor );
		vec3 iridescenceFresnelMetallic = evalIridescence( 1.0, material.iridescenceIOR, dotNVi, material.iridescenceThickness, material.diffuseColor );
		material.iridescenceFresnel = mix( iridescenceFresnelDielectric, iridescenceFresnelMetallic, material.metalness );
		material.iridescenceF0Dielectric = Schlick_to_F0( iridescenceFresnelDielectric, 1.0, dotNVi );
		material.iridescenceF0Metallic = Schlick_to_F0( iridescenceFresnelMetallic, 1.0, dotNVi );
	}
#endif
#ifdef STANDARD
	float dotNVms = saturate( dot( geometryNormal, geometryViewDir ) );
	material.dfg = texture2D( dfgLUT, vec2( material.roughness, dotNVms ) ).rg;
	#if ( NUM_SUN_LIGHTS > 0 || NUM_DIR_LIGHTS > 0 || NUM_POINT_LIGHTS > 0 || NUM_SPOT_LIGHTS > 0 )
		float EssMs = material.dfg.x + material.dfg.y;
		material.multiScatteringCompensation = 1.0 + material.specularColorBlended * ( 1.0 / EssMs - 1.0 );
	#endif
#endif
IncidentLight directLight;
#if ( NUM_POINT_LIGHTS > 0 ) && defined( RE_Direct )
	PointLight pointLight;
	#if defined( USE_SHADOWMAP ) && NUM_POINT_LIGHT_SHADOWS > 0
	PointLightShadow pointLightShadow;
	#endif
	#pragma unroll_loop_start
	for ( int i = 0; i < NUM_POINT_LIGHTS; i ++ ) {
		pointLight = pointLights[ i ];
		getPointLightInfo( pointLight, geometryPosition, directLight );
		#if defined( USE_SHADOWMAP ) && ( UNROLLED_LOOP_INDEX < NUM_POINT_LIGHT_SHADOWS ) && ( defined( SHADOWMAP_TYPE_PCF ) || defined( SHADOWMAP_TYPE_BASIC ) )
		pointLightShadow = pointLightShadows[ i ];
		directLight.color *= ( directLight.visible && receiveShadow ) ? getPointShadow( pointShadowMap[ i ], pointLightShadow.shadowMapSize, pointLightShadow.shadowIntensity, pointLightShadow.shadowBias, pointLightShadow.shadowRadius, vPointShadowCoord[ i ], pointLightShadow.shadowCameraNear, pointLightShadow.shadowCameraFar ) : 1.0;
		#endif
		RE_Direct( directLight, geometryPosition, geometryNormal, geometryViewDir, geometryClearcoatNormal, material, reflectedLight );
	}
	#pragma unroll_loop_end
#endif
#if ( NUM_SPOT_LIGHTS > 0 ) && defined( RE_Direct )
	SpotLight spotLight;
	vec4 spotColor;
	vec3 spotLightCoord;
	bool inSpotLightMap;
	#if defined( USE_SHADOWMAP ) && NUM_SPOT_LIGHT_SHADOWS > 0
	SpotLightShadow spotLightShadow;
	#endif
	#pragma unroll_loop_start
	for ( int i = 0; i < NUM_SPOT_LIGHTS; i ++ ) {
		spotLight = spotLights[ i ];
		getSpotLightInfo( spotLight, geometryPosition, directLight );
		#if ( UNROLLED_LOOP_INDEX < NUM_SPOT_LIGHT_SHADOWS_WITH_MAPS )
		#define SPOT_LIGHT_MAP_INDEX UNROLLED_LOOP_INDEX
		#elif ( UNROLLED_LOOP_INDEX < NUM_SPOT_LIGHT_SHADOWS )
		#define SPOT_LIGHT_MAP_INDEX NUM_SPOT_LIGHT_MAPS
		#else
		#define SPOT_LIGHT_MAP_INDEX ( UNROLLED_LOOP_INDEX - NUM_SPOT_LIGHT_SHADOWS + NUM_SPOT_LIGHT_SHADOWS_WITH_MAPS )
		#endif
		#if ( SPOT_LIGHT_MAP_INDEX < NUM_SPOT_LIGHT_MAPS )
			spotLightCoord = vSpotLightCoord[ i ].xyz / vSpotLightCoord[ i ].w;
			inSpotLightMap = all( lessThan( abs( spotLightCoord * 2. - 1. ), vec3( 1.0 ) ) );
			spotColor = texture2D( spotLightMap[ SPOT_LIGHT_MAP_INDEX ], spotLightCoord.xy );
			directLight.color = inSpotLightMap ? directLight.color * spotColor.rgb : directLight.color;
		#endif
		#undef SPOT_LIGHT_MAP_INDEX
		#if defined( USE_SHADOWMAP ) && ( UNROLLED_LOOP_INDEX < NUM_SPOT_LIGHT_SHADOWS )
		spotLightShadow = spotLightShadows[ i ];
		directLight.color *= ( directLight.visible && receiveShadow ) ? getShadow( spotShadowMap[ i ], spotLightShadow.shadowMapSize, spotLightShadow.shadowIntensity, spotLightShadow.shadowBias, spotLightShadow.shadowRadius, vSpotLightCoord[ i ] ) : 1.0;
		#endif
		RE_Direct( directLight, geometryPosition, geometryNormal, geometryViewDir, geometryClearcoatNormal, material, reflectedLight );
	}
	#pragma unroll_loop_end
#endif
#if ( NUM_SUN_LIGHTS > 0 ) && defined( RE_Direct )
	SunLight sunLight;
	#if defined( USE_SHADOWMAP ) && NUM_SUN_LIGHT_SHADOWS > 0
	SunLightShadow sunLightShadow;
	#endif
	#pragma unroll_loop_start
	for ( int i = 0; i < NUM_SUN_LIGHTS; i ++ ) {
		sunLight = sunLights[ i ];
		getSunLightInfo( sunLight, directLight );
		#if defined( USE_SHADOWMAP ) && ( UNROLLED_LOOP_INDEX < NUM_SUN_LIGHT_SHADOWS )
		sunLightShadow = sunLightShadows[ i ];
		directLight.color *= ( directLight.visible && receiveShadow ) ? getSunShadow( sunShadowMap[ i ], sunLightShadow, UNROLLED_LOOP_INDEX ) : 1.0;
		#endif
		RE_Direct( directLight, geometryPosition, geometryNormal, geometryViewDir, geometryClearcoatNormal, material, reflectedLight );
	}
	#pragma unroll_loop_end
#endif
#if ( NUM_DIR_LIGHTS > 0 ) && defined( RE_Direct )
	DirectionalLight directionalLight;
	#if defined( USE_SHADOWMAP ) && NUM_DIR_LIGHT_SHADOWS > 0
	DirectionalLightShadow directionalLightShadow;
	#endif
	#pragma unroll_loop_start
	for ( int i = 0; i < NUM_DIR_LIGHTS; i ++ ) {
		directionalLight = directionalLights[ i ];
		getDirectionalLightInfo( directionalLight, directLight );
		#if defined( USE_SHADOWMAP ) && ( UNROLLED_LOOP_INDEX < NUM_DIR_LIGHT_SHADOWS )
		directionalLightShadow = directionalLightShadows[ i ];
		directLight.color *= ( directLight.visible && receiveShadow ) ? getShadow( directionalShadowMap[ i ], directionalLightShadow.shadowMapSize, directionalLightShadow.shadowIntensity, directionalLightShadow.shadowBias, directionalLightShadow.shadowRadius, vDirectionalShadowCoord[ i ] ) : 1.0;
		#endif
		RE_Direct( directLight, geometryPosition, geometryNormal, geometryViewDir, geometryClearcoatNormal, material, reflectedLight );
	}
	#pragma unroll_loop_end
#endif
#if ( NUM_RECT_AREA_LIGHTS > 0 ) && defined( RE_Direct_RectArea )
	RectAreaLight rectAreaLight;
	#pragma unroll_loop_start
	for ( int i = 0; i < NUM_RECT_AREA_LIGHTS; i ++ ) {
		rectAreaLight = rectAreaLights[ i ];
		RE_Direct_RectArea( rectAreaLight, geometryPosition, geometryNormal, geometryViewDir, geometryClearcoatNormal, material, reflectedLight );
	}
	#pragma unroll_loop_end
#endif
#if defined( RE_IndirectDiffuse )
	vec3 iblIrradiance = vec3( 0.0 );
	vec3 irradiance = getAmbientLightIrradiance( ambientLightColor );
	#if defined( USE_LIGHT_PROBES )
		irradiance += getLightProbeIrradiance( lightProbe, geometryNormal );
	#endif
	#if ( NUM_HEMI_LIGHTS > 0 )
		#pragma unroll_loop_start
		for ( int i = 0; i < NUM_HEMI_LIGHTS; i ++ ) {
			irradiance += getHemisphereLightIrradiance( hemisphereLights[ i ], geometryNormal );
		}
		#pragma unroll_loop_end
	#endif
	#if NUM_LIGHT_PROBE_GRIDS > 0
		vec3 probeWorldPos = ( ( vec4( geometryPosition, 1.0 ) - viewMatrix[ 3 ] ) * viewMatrix ).xyz;
		vec3 probeWorldNormal = transformNormalByInverseViewMatrix( geometryNormal, viewMatrix );
		int probeGrid = - 1;
		#pragma unroll_loop_start
		for ( int i = 0; i < NUM_LIGHT_PROBE_GRIDS; i ++ ) {
			if ( isInsideLightProbeGrid( probeWorldPos, probeWorldNormal, probesMin[ i ], probesMax[ i ], probesResolution[ i ] ) ) probeGrid = UNROLLED_LOOP_INDEX;
		}
		#pragma unroll_loop_end
		#pragma unroll_loop_start
		for ( int i = 0; i < NUM_LIGHT_PROBE_GRIDS; i ++ ) {
			if ( probeGrid == UNROLLED_LOOP_INDEX ) irradiance += getLightProbeGridIrradiance( probesSH[ i ], probesMin[ i ], probesMax[ i ], probesResolution[ i ], probeWorldPos, probeWorldNormal );
		}
		#pragma unroll_loop_end
	#endif
#endif
#if defined( RE_IndirectSpecular )
	vec3 radiance = vec3( 0.0 );
	vec3 clearcoatRadiance = vec3( 0.0 );
#endif`,a_=`#if defined( RE_IndirectDiffuse )
	#ifdef USE_LIGHTMAP
		vec4 lightMapTexel = texture2D( lightMap, vLightMapUv );
		vec3 lightMapIrradiance = lightMapTexel.rgb * lightMapIntensity;
		irradiance += lightMapIrradiance;
	#endif
	#if defined( USE_ENVMAP ) && defined( ENVMAP_TYPE_PMREM )
		#if defined( STANDARD ) || defined( LAMBERT ) || defined( PHONG )
			iblIrradiance += getIBLIrradiance( geometryNormal );
		#endif
	#endif
#endif
#if defined( USE_ENVMAP ) && defined( RE_IndirectSpecular )
	#ifdef USE_ANISOTROPY
		vec3 iblRadiance = getIBLAnisotropyRadiance( geometryViewDir, geometryNormal, material.roughness, material.anisotropyB, material.anisotropy );
	#else
		vec3 iblRadiance = getIBLRadiance( geometryViewDir, geometryNormal, material.roughness );
	#endif
	#ifdef USE_RETROREFLECTION
		#ifdef USE_ANISOTROPY
			vec3 retroIBLRadiance = getIBLAnisotropyRetroRadiance( geometryViewDir, geometryNormal, material.roughness, material.anisotropyB, material.anisotropy );
		#else
			vec3 retroIBLRadiance = getIBLRetroRadiance( geometryViewDir, geometryNormal, material.roughness );
		#endif
		iblRadiance = mix( iblRadiance, retroIBLRadiance, saturate( material.retroreflectivity ) );
	#endif
	radiance += iblRadiance;
	#ifdef USE_CLEARCOAT
		clearcoatRadiance += getIBLRadiance( geometryViewDir, geometryClearcoatNormal, material.clearcoatRoughness );
	#endif
#endif`,c_=`#if defined( RE_IndirectDiffuse )
	#if defined( LAMBERT ) || defined( PHONG )
		irradiance += iblIrradiance;
	#endif
	RE_IndirectDiffuse( irradiance, geometryPosition, geometryNormal, geometryViewDir, geometryClearcoatNormal, material, reflectedLight );
#endif
#if defined( RE_IndirectSpecular )
	RE_IndirectSpecular( radiance, iblIrradiance, clearcoatRadiance, geometryPosition, geometryNormal, geometryViewDir, geometryClearcoatNormal, material, reflectedLight );
#endif`,l_=`#if NUM_LIGHT_PROBE_GRIDS > 0
uniform highp sampler3D probesSH[ NUM_LIGHT_PROBE_GRIDS ];
uniform vec3 probesMin[ NUM_LIGHT_PROBE_GRIDS ];
uniform vec3 probesMax[ NUM_LIGHT_PROBE_GRIDS ];
uniform vec3 probesResolution[ NUM_LIGHT_PROBE_GRIDS ];
bool isInsideLightProbeGrid( vec3 worldPos, vec3 worldNormal, vec3 probesMin, vec3 probesMax, vec3 probesResolution ) {
	vec3 spacing = ( probesMax - probesMin ) / probesResolution;
	vec3 samplePos = worldPos + worldNormal * spacing * 0.5;
	vec3 margin = spacing * 0.01;
	return all( greaterThanEqual( samplePos, probesMin - margin ) ) && all( lessThanEqual( samplePos, probesMax + margin ) );
}
vec3 getLightProbeGridIrradiance( highp sampler3D probesSH, vec3 probesMin, vec3 probesMax, vec3 probesResolution, vec3 worldPos, vec3 worldNormal ) {
	vec3 res = probesResolution;
	vec3 gridRange = probesMax - probesMin;
	vec3 probeSpacing = gridRange / res;
	vec3 samplePos = worldPos + worldNormal * probeSpacing * 0.5;
	vec3 uvw = clamp( ( samplePos - probesMin ) / gridRange, 0.5 / res, 1.0 - 0.5 / res );
	float nz          = res.z;
	float paddedSlices = nz + 2.0;
	float atlasDepth  = 7.0 * paddedSlices;
	float uvZBase     = uvw.z * nz + 1.0;
	vec4 s0 = texture( probesSH, vec3( uvw.xy, ( uvZBase                       ) / atlasDepth ) );
	vec4 s1 = texture( probesSH, vec3( uvw.xy, ( uvZBase +       paddedSlices   ) / atlasDepth ) );
	vec4 s2 = texture( probesSH, vec3( uvw.xy, ( uvZBase + 2.0 * paddedSlices   ) / atlasDepth ) );
	vec4 s3 = texture( probesSH, vec3( uvw.xy, ( uvZBase + 3.0 * paddedSlices   ) / atlasDepth ) );
	vec4 s4 = texture( probesSH, vec3( uvw.xy, ( uvZBase + 4.0 * paddedSlices   ) / atlasDepth ) );
	vec4 s5 = texture( probesSH, vec3( uvw.xy, ( uvZBase + 5.0 * paddedSlices   ) / atlasDepth ) );
	vec4 s6 = texture( probesSH, vec3( uvw.xy, ( uvZBase + 6.0 * paddedSlices   ) / atlasDepth ) );
	vec3 c0 = s0.xyz;
	vec3 c1 = vec3( s0.w, s1.xy );
	vec3 c2 = vec3( s1.zw, s2.x );
	vec3 c3 = s2.yzw;
	vec3 c4 = s3.xyz;
	vec3 c5 = vec3( s3.w, s4.xy );
	vec3 c6 = vec3( s4.zw, s5.x );
	vec3 c7 = s5.yzw;
	vec3 c8 = s6.xyz;
	float x = worldNormal.x, y = worldNormal.y, z = worldNormal.z;
	vec3 result = c0 * 0.886227;
	result += c1 * 2.0 * 0.511664 * y;
	result += c2 * 2.0 * 0.511664 * z;
	result += c3 * 2.0 * 0.511664 * x;
	result += c4 * 2.0 * 0.429043 * x * y;
	result += c5 * 2.0 * 0.429043 * y * z;
	result += c6 * ( 0.743125 * z * z - 0.247708 );
	result += c7 * 2.0 * 0.429043 * x * z;
	result += c8 * 0.429043 * ( x * x - y * y );
	return max( result, vec3( 0.0 ) );
}
#endif`,h_=`#if defined( USE_LOGARITHMIC_DEPTH_BUFFER )
	gl_FragDepth = vIsPerspective == 0.0 ? gl_FragCoord.z : log2( vFragDepth ) * logDepthBufFC * 0.5;
#endif`,u_=`#if defined( USE_LOGARITHMIC_DEPTH_BUFFER )
	uniform float logDepthBufFC;
	varying float vFragDepth;
	varying float vIsPerspective;
#endif`,d_=`#ifdef USE_LOGARITHMIC_DEPTH_BUFFER
	varying float vFragDepth;
	varying float vIsPerspective;
#endif`,f_=`#ifdef USE_LOGARITHMIC_DEPTH_BUFFER
	vFragDepth = 1.0 + gl_Position.w;
	vIsPerspective = float( isPerspectiveMatrix( projectionMatrix ) );
#endif`,p_=`#ifdef USE_MAP
	vec4 sampledDiffuseColor = texture2D( map, vMapUv );
	#ifdef DECODE_VIDEO_TEXTURE
		sampledDiffuseColor = sRGBTransferEOTF( sampledDiffuseColor );
	#endif
	diffuseColor *= sampledDiffuseColor;
#endif`,m_=`#ifdef USE_MAP
	uniform sampler2D map;
#endif`,g_=`#if defined( USE_MAP ) || defined( USE_ALPHAMAP )
	#if defined( USE_POINTS_UV )
		vec2 uv = vUv;
	#else
		vec2 uv = ( uvTransform * vec3( gl_PointCoord.x, 1.0 - gl_PointCoord.y, 1 ) ).xy;
	#endif
#endif
#ifdef USE_MAP
	diffuseColor *= texture2D( map, uv );
#endif
#ifdef USE_ALPHAMAP
	diffuseColor.a *= texture2D( alphaMap, uv ).g;
#endif`,x_=`#if defined( USE_POINTS_UV )
	varying vec2 vUv;
#else
	#if defined( USE_MAP ) || defined( USE_ALPHAMAP )
		uniform mat3 uvTransform;
	#endif
#endif
#ifdef USE_MAP
	uniform sampler2D map;
#endif
#ifdef USE_ALPHAMAP
	uniform sampler2D alphaMap;
#endif`,__=`float metalnessFactor = metalness;
#ifdef USE_METALNESSMAP
	vec4 texelMetalness = texture2D( metalnessMap, vMetalnessMapUv );
	metalnessFactor *= texelMetalness.b;
#endif`,y_=`#ifdef USE_METALNESSMAP
	uniform sampler2D metalnessMap;
#endif`,v_=`#ifdef USE_INSTANCING_MORPH
	float morphTargetInfluences[ MORPHTARGETS_COUNT ];
	float morphTargetBaseInfluence = texelFetch( morphTexture, ivec2( 0, gl_InstanceID ), 0 ).r;
	for ( int i = 0; i < MORPHTARGETS_COUNT; i ++ ) {
		morphTargetInfluences[i] =  texelFetch( morphTexture, ivec2( i + 1, gl_InstanceID ), 0 ).r;
	}
#endif`,M_=`#if defined( USE_MORPHCOLORS )
	#if defined( USE_COLOR_ALPHA )
		vColor *= morphTargetBaseInfluence;
	#elif defined( USE_COLOR )
		vColor.rgb *= morphTargetBaseInfluence;
	#endif
	for ( int i = 0; i < MORPHTARGETS_COUNT; i ++ ) {
		#if defined( USE_COLOR_ALPHA )
			if ( morphTargetInfluences[ i ] != 0.0 ) vColor += getMorph( gl_VertexID, i, 2 ) * morphTargetInfluences[ i ];
		#elif defined( USE_COLOR )
			if ( morphTargetInfluences[ i ] != 0.0 ) vColor.rgb += getMorph( gl_VertexID, i, 2 ).rgb * morphTargetInfluences[ i ];
		#endif
	}
#endif`,b_=`#ifdef USE_MORPHNORMALS
	objectNormal *= morphTargetBaseInfluence;
	for ( int i = 0; i < MORPHTARGETS_COUNT; i ++ ) {
		if ( morphTargetInfluences[ i ] != 0.0 ) objectNormal += getMorph( gl_VertexID, i, 1 ).xyz * morphTargetInfluences[ i ];
	}
#endif`,S_=`#ifdef USE_MORPHTARGETS
	#ifndef USE_INSTANCING_MORPH
		uniform float morphTargetBaseInfluence;
		uniform float morphTargetInfluences[ MORPHTARGETS_COUNT ];
	#endif
	uniform sampler2DArray morphTargetsTexture;
	uniform ivec2 morphTargetsTextureSize;
	vec4 getMorph( const in int vertexIndex, const in int morphTargetIndex, const in int offset ) {
		int texelIndex = vertexIndex * MORPHTARGETS_TEXTURE_STRIDE + offset;
		int y = texelIndex / morphTargetsTextureSize.x;
		int x = texelIndex - y * morphTargetsTextureSize.x;
		ivec3 morphUV = ivec3( x, y, morphTargetIndex );
		return texelFetch( morphTargetsTexture, morphUV, 0 );
	}
#endif`,T_=`#ifdef USE_MORPHTARGETS
	transformed *= morphTargetBaseInfluence;
	for ( int i = 0; i < MORPHTARGETS_COUNT; i ++ ) {
		if ( morphTargetInfluences[ i ] != 0.0 ) transformed += getMorph( gl_VertexID, i, 0 ).xyz * morphTargetInfluences[ i ];
	}
#endif`,w_=`float faceDirection = gl_FrontFacing ? 1.0 : - 1.0;
#ifdef FLAT_SHADED
	vec3 fdx = dFdx( vViewPosition );
	vec3 fdy = dFdy( vViewPosition );
	vec3 normal = normalize( cross( fdx, fdy ) );
#else
	vec3 normal = normalize( vNormal );
	#ifdef DOUBLE_SIDED
		normal *= faceDirection;
	#endif
#endif
#if defined( USE_NORMALMAP_TANGENTSPACE ) || defined( USE_CLEARCOAT_NORMALMAP ) || defined( USE_ANISOTROPY )
	#ifdef USE_TANGENT
		mat3 tbn = mat3( normalize( vTangent ), normalize( vBitangent ), normal );
	#else
		mat3 tbn = getTangentFrame( - vViewPosition, normal,
		#if defined( USE_NORMALMAP )
			vNormalMapUv
		#elif defined( USE_CLEARCOAT_NORMALMAP )
			vClearcoatNormalMapUv
		#else
			vUv
		#endif
		);
	#endif
	#ifdef DOUBLE_SIDED
		tbn[0] *= faceDirection;
		tbn[1] *= faceDirection;
	#endif
#endif
#ifdef USE_CLEARCOAT_NORMALMAP
	#ifdef USE_TANGENT
		mat3 tbn2 = mat3( normalize( vTangent ), normalize( vBitangent ), normal );
	#else
		mat3 tbn2 = getTangentFrame( - vViewPosition, normal, vClearcoatNormalMapUv );
	#endif
	#ifdef DOUBLE_SIDED
		tbn2[0] *= faceDirection;
		tbn2[1] *= faceDirection;
	#endif
#endif
vec3 nonPerturbedNormal = normal;`,E_=`#ifdef USE_NORMALMAP_OBJECTSPACE
	normal = texture2D( normalMap, vNormalMapUv ).xyz * 2.0 - 1.0;
	#ifdef FLIP_SIDED
		normal = - normal;
	#endif
	#ifdef DOUBLE_SIDED
		normal = normal * faceDirection;
	#endif
	normal = normalize( normalMatrix * normal );
#elif defined( USE_NORMALMAP_TANGENTSPACE )
	vec3 mapN = texture2D( normalMap, vNormalMapUv ).xyz * 2.0 - 1.0;
	#if defined( USE_PACKED_NORMALMAP )
		mapN = vec3( mapN.xy, sqrt( saturate( 1.0 - dot( mapN.xy, mapN.xy ) ) ) );
	#endif
	mapN.xy *= normalScale;
	normal = normalize( tbn * mapN );
#elif defined( USE_BUMPMAP )
	normal = perturbNormalArb( - vViewPosition, normal, dHdxy_fwd(), faceDirection );
#endif`,A_=`#ifndef FLAT_SHADED
	varying vec3 vNormal;
	#ifdef USE_TANGENT
		varying vec3 vTangent;
		varying vec3 vBitangent;
	#endif
#endif`,R_=`#ifndef FLAT_SHADED
	varying vec3 vNormal;
	#ifdef USE_TANGENT
		varying vec3 vTangent;
		varying vec3 vBitangent;
	#endif
#endif`,C_=`#ifndef FLAT_SHADED
	vNormal = normalize( transformedNormal );
	#ifdef USE_TANGENT
		vTangent = normalize( transformedTangent );
		vBitangent = normalize( cross( vNormal, vTangent ) * tangent.w );
		#ifdef FLIP_SIDED
			vBitangent = - vBitangent;
		#endif
	#endif
#endif`,P_=`#ifdef USE_NORMALMAP
	uniform sampler2D normalMap;
	uniform vec2 normalScale;
#endif
#ifdef USE_NORMALMAP_OBJECTSPACE
	uniform mat3 normalMatrix;
#endif
#if ! defined ( USE_TANGENT ) && ( defined ( USE_NORMALMAP_TANGENTSPACE ) || defined ( USE_CLEARCOAT_NORMALMAP ) || defined( USE_ANISOTROPY ) )
	mat3 getTangentFrame( vec3 eye_pos, vec3 surf_norm, vec2 uv ) {
		vec3 q0 = dFdx( eye_pos.xyz );
		vec3 q1 = dFdy( eye_pos.xyz );
		vec2 st0 = dFdx( uv.st );
		vec2 st1 = dFdy( uv.st );
		vec3 N = surf_norm;
		vec3 q1perp = cross( q1, N );
		vec3 q0perp = cross( N, q0 );
		vec3 T = q1perp * st0.x + q0perp * st1.x;
		vec3 B = q1perp * st0.y + q0perp * st1.y;
		float det = max( dot( T, T ), dot( B, B ) );
		float scale = ( det == 0.0 ) ? 0.0 : inversesqrt( det );
		return mat3( T * scale, B * scale, N );
	}
#endif`,I_=`#ifdef USE_CLEARCOAT
	vec3 clearcoatNormal = nonPerturbedNormal;
#endif`,L_=`#ifdef USE_CLEARCOAT_NORMALMAP
	vec3 clearcoatMapN = texture2D( clearcoatNormalMap, vClearcoatNormalMapUv ).xyz * 2.0 - 1.0;
	clearcoatMapN.xy *= clearcoatNormalScale;
	clearcoatNormal = normalize( tbn2 * clearcoatMapN );
#endif`,D_=`#ifdef USE_CLEARCOATMAP
	uniform sampler2D clearcoatMap;
#endif
#ifdef USE_CLEARCOAT_NORMALMAP
	uniform sampler2D clearcoatNormalMap;
	uniform vec2 clearcoatNormalScale;
#endif
#ifdef USE_CLEARCOAT_ROUGHNESSMAP
	uniform sampler2D clearcoatRoughnessMap;
#endif`,N_=`#ifdef USE_IRIDESCENCEMAP
	uniform sampler2D iridescenceMap;
#endif
#ifdef USE_IRIDESCENCE_THICKNESSMAP
	uniform sampler2D iridescenceThicknessMap;
#endif`,F_=`#ifdef OPAQUE
diffuseColor.a = 1.0;
#endif
#ifdef USE_TRANSMISSION
diffuseColor.a *= material.transmissionAlpha;
#endif
gl_FragColor = vec4( outgoingLight, diffuseColor.a );`,U_=`vec3 packNormalToRGB( const in vec3 normal ) {
	return normalize( normal ) * 0.5 + 0.5;
}
vec3 unpackRGBToNormal( const in vec3 rgb ) {
	return 2.0 * rgb.xyz - 1.0;
}
const float PackUpscale = 256. / 255.;const float UnpackDownscale = 255. / 256.;const float ShiftRight8 = 1. / 256.;
const float Inv255 = 1. / 255.;
const vec4 PackFactors = vec4( 1.0, 256.0, 256.0 * 256.0, 256.0 * 256.0 * 256.0 );
const vec2 UnpackFactors2 = vec2( UnpackDownscale, 1.0 / PackFactors.g );
const vec3 UnpackFactors3 = vec3( UnpackDownscale / PackFactors.rg, 1.0 / PackFactors.b );
const vec4 UnpackFactors4 = vec4( UnpackDownscale / PackFactors.rgb, 1.0 / PackFactors.a );
vec4 packDepthToRGBA( const in float v ) {
	if( v <= 0.0 )
		return vec4( 0., 0., 0., 0. );
	if( v >= 1.0 )
		return vec4( 1., 1., 1., 1. );
	float vuf;
	float af = modf( v * PackFactors.a, vuf );
	float bf = modf( vuf * ShiftRight8, vuf );
	float gf = modf( vuf * ShiftRight8, vuf );
	return vec4( vuf * Inv255, gf * PackUpscale, bf * PackUpscale, af );
}
vec3 packDepthToRGB( const in float v ) {
	if( v <= 0.0 )
		return vec3( 0., 0., 0. );
	if( v >= 1.0 )
		return vec3( 1., 1., 1. );
	float vuf;
	float bf = modf( v * PackFactors.b, vuf );
	float gf = modf( vuf * ShiftRight8, vuf );
	return vec3( vuf * Inv255, gf * PackUpscale, bf );
}
vec2 packDepthToRG( const in float v ) {
	if( v <= 0.0 )
		return vec2( 0., 0. );
	if( v >= 1.0 )
		return vec2( 1., 1. );
	float vuf;
	float gf = modf( v * 256., vuf );
	return vec2( vuf * Inv255, gf );
}
float unpackRGBAToDepth( const in vec4 v ) {
	return dot( v, UnpackFactors4 );
}
float unpackRGBToDepth( const in vec3 v ) {
	return dot( v, UnpackFactors3 );
}
float unpackRGToDepth( const in vec2 v ) {
	return v.r * UnpackFactors2.r + v.g * UnpackFactors2.g;
}
vec4 pack2HalfToRGBA( const in vec2 v ) {
	vec4 r = vec4( v.x, fract( v.x * 255.0 ), v.y, fract( v.y * 255.0 ) );
	return vec4( r.x - r.y / 255.0, r.y, r.z - r.w / 255.0, r.w );
}
vec2 unpackRGBATo2Half( const in vec4 v ) {
	return vec2( v.x + ( v.y / 255.0 ), v.z + ( v.w / 255.0 ) );
}
float viewZToOrthographicDepth( const in float viewZ, const in float near, const in float far ) {
	return ( viewZ + near ) / ( near - far );
}
float orthographicDepthToViewZ( const in float depth, const in float near, const in float far ) {
	#ifdef USE_REVERSED_DEPTH_BUFFER
	
		return depth * ( far - near ) - far;
	#else
		return depth * ( near - far ) - near;
	#endif
}
float viewZToPerspectiveDepth( const in float viewZ, const in float near, const in float far ) {
	return ( ( near + viewZ ) * far ) / ( ( far - near ) * viewZ );
}
float perspectiveDepthToViewZ( const in float depth, const in float near, const in float far ) {
	
	#ifdef USE_REVERSED_DEPTH_BUFFER
		return ( near * far ) / ( ( near - far ) * depth - near );
	#else
		return ( near * far ) / ( ( far - near ) * depth - far );
	#endif
}`,O_=`#ifdef PREMULTIPLIED_ALPHA
	gl_FragColor.rgb *= gl_FragColor.a;
#endif`,B_=`vec4 mvPosition = vec4( transformed, 1.0 );
#ifdef USE_BATCHING
	mvPosition = batchingMatrix * mvPosition;
#endif
#ifdef USE_INSTANCING
	mvPosition = instanceMatrix * mvPosition;
#endif
mvPosition = modelViewMatrix * mvPosition;
gl_Position = projectionMatrix * mvPosition;`,k_=`#ifdef DITHERING
	gl_FragColor.rgb = dithering( gl_FragColor.rgb );
#endif`,z_=`#ifdef DITHERING
	vec3 dithering( vec3 color ) {
		float grid_position = rand( gl_FragCoord.xy );
		vec3 dither_shift_RGB = vec3( 0.25 / 255.0, -0.25 / 255.0, 0.25 / 255.0 );
		dither_shift_RGB = mix( 2.0 * dither_shift_RGB, -2.0 * dither_shift_RGB, grid_position );
		return color + dither_shift_RGB;
	}
#endif`,H_=`float roughnessFactor = roughness;
#ifdef USE_ROUGHNESSMAP
	vec4 texelRoughness = texture2D( roughnessMap, vRoughnessMapUv );
	roughnessFactor *= texelRoughness.g;
#endif`,G_=`#ifdef USE_ROUGHNESSMAP
	uniform sampler2D roughnessMap;
#endif`,V_=`#if NUM_SPOT_LIGHT_COORDS > 0
	varying vec4 vSpotLightCoord[ NUM_SPOT_LIGHT_COORDS ];
#endif
#if NUM_SPOT_LIGHT_MAPS > 0
	uniform sampler2D spotLightMap[ NUM_SPOT_LIGHT_MAPS ];
#endif
#ifdef USE_SHADOWMAP
	#if NUM_SUN_LIGHT_SHADOWS > 0
		#define SUN_LIGHT_CASCADES 2
		#if defined( SHADOWMAP_TYPE_PCF )
			uniform sampler2DShadow sunShadowMap[ NUM_SUN_LIGHT_SHADOWS ];
		#else
			uniform sampler2D sunShadowMap[ NUM_SUN_LIGHT_SHADOWS ];
		#endif
		uniform mat4 sunShadowMatrix[ NUM_SUN_LIGHT_SHADOWS * SUN_LIGHT_CASCADES ];
		uniform vec4 sunShadowCascade[ NUM_SUN_LIGHT_SHADOWS * SUN_LIGHT_CASCADES ];
		varying vec4 vSunShadowWorldPosition;
		varying vec3 vSunShadowWorldNormal;
		struct SunLightShadow {
			float shadowIntensity;
			float shadowBias;
			float shadowNormalBias;
			float shadowRadius;
			vec2 shadowMapSize;
		};
		uniform SunLightShadow sunLightShadows[ NUM_SUN_LIGHT_SHADOWS ];
	#endif
	#if NUM_DIR_LIGHT_SHADOWS > 0
		#if defined( SHADOWMAP_TYPE_PCF )
			uniform sampler2DShadow directionalShadowMap[ NUM_DIR_LIGHT_SHADOWS ];
		#else
			uniform sampler2D directionalShadowMap[ NUM_DIR_LIGHT_SHADOWS ];
		#endif
		varying vec4 vDirectionalShadowCoord[ NUM_DIR_LIGHT_SHADOWS ];
		struct DirectionalLightShadow {
			float shadowIntensity;
			float shadowBias;
			float shadowNormalBias;
			float shadowRadius;
			vec2 shadowMapSize;
		};
		uniform DirectionalLightShadow directionalLightShadows[ NUM_DIR_LIGHT_SHADOWS ];
	#endif
	#if NUM_SPOT_LIGHT_SHADOWS > 0
		#if defined( SHADOWMAP_TYPE_PCF )
			uniform sampler2DShadow spotShadowMap[ NUM_SPOT_LIGHT_SHADOWS ];
		#else
			uniform sampler2D spotShadowMap[ NUM_SPOT_LIGHT_SHADOWS ];
		#endif
		struct SpotLightShadow {
			float shadowIntensity;
			float shadowBias;
			float shadowNormalBias;
			float shadowRadius;
			vec2 shadowMapSize;
		};
		uniform SpotLightShadow spotLightShadows[ NUM_SPOT_LIGHT_SHADOWS ];
	#endif
	#if NUM_POINT_LIGHT_SHADOWS > 0
		#if defined( SHADOWMAP_TYPE_PCF )
			uniform samplerCubeShadow pointShadowMap[ NUM_POINT_LIGHT_SHADOWS ];
		#elif defined( SHADOWMAP_TYPE_BASIC )
			uniform samplerCube pointShadowMap[ NUM_POINT_LIGHT_SHADOWS ];
		#endif
		varying vec4 vPointShadowCoord[ NUM_POINT_LIGHT_SHADOWS ];
		struct PointLightShadow {
			float shadowIntensity;
			float shadowBias;
			float shadowNormalBias;
			float shadowRadius;
			vec2 shadowMapSize;
			float shadowCameraNear;
			float shadowCameraFar;
		};
		uniform PointLightShadow pointLightShadows[ NUM_POINT_LIGHT_SHADOWS ];
	#endif
	#if defined( SHADOWMAP_TYPE_PCF )
		float interleavedGradientNoise( vec2 position ) {
			return fract( 52.9829189 * fract( dot( position, vec2( 0.06711056, 0.00583715 ) ) ) );
		}
		vec2 vogelDiskSample( int sampleIndex, int samplesCount, float phi ) {
			const float goldenAngle = 2.399963229728653;
			float r = sqrt( ( float( sampleIndex ) + 0.5 ) / float( samplesCount ) );
			float theta = float( sampleIndex ) * goldenAngle + phi;
			return vec2( cos( theta ), sin( theta ) ) * r;
		}
	#endif
	#if defined( SHADOWMAP_TYPE_PCF )
		float getShadow( sampler2DShadow shadowMap, vec2 shadowMapSize, float shadowIntensity, float shadowBias, float shadowRadius, vec4 shadowCoord ) {
			float shadow = 1.0;
			shadowCoord.xyz /= shadowCoord.w;
			#ifdef USE_REVERSED_DEPTH_BUFFER
				shadowCoord.z -= shadowBias;
			#else
				shadowCoord.z += shadowBias;
			#endif
			bool inFrustum = shadowCoord.x >= 0.0 && shadowCoord.x <= 1.0 && shadowCoord.y >= 0.0 && shadowCoord.y <= 1.0;
			bool frustumTest = inFrustum && shadowCoord.z <= 1.0;
			if ( frustumTest ) {
				vec2 texelSize = vec2( 1.0 ) / shadowMapSize;
				vec2 radius = shadowRadius * texelSize;
				float phi = interleavedGradientNoise( gl_FragCoord.xy ) * PI2;
				shadow = (
					texture( shadowMap, vec3( shadowCoord.xy + vogelDiskSample( 0, 5, phi ) * radius, shadowCoord.z ) ) +
					texture( shadowMap, vec3( shadowCoord.xy + vogelDiskSample( 1, 5, phi ) * radius, shadowCoord.z ) ) +
					texture( shadowMap, vec3( shadowCoord.xy + vogelDiskSample( 2, 5, phi ) * radius, shadowCoord.z ) ) +
					texture( shadowMap, vec3( shadowCoord.xy + vogelDiskSample( 3, 5, phi ) * radius, shadowCoord.z ) ) +
					texture( shadowMap, vec3( shadowCoord.xy + vogelDiskSample( 4, 5, phi ) * radius, shadowCoord.z ) )
				) * 0.2;
			}
			return mix( 1.0, shadow, shadowIntensity );
		}
	#elif defined( SHADOWMAP_TYPE_VSM )
		float getShadow( sampler2D shadowMap, vec2 shadowMapSize, float shadowIntensity, float shadowBias, float shadowRadius, vec4 shadowCoord ) {
			float shadow = 1.0;
			shadowCoord.xyz /= shadowCoord.w;
			#ifdef USE_REVERSED_DEPTH_BUFFER
				shadowCoord.z -= shadowBias;
			#else
				shadowCoord.z += shadowBias;
			#endif
			bool inFrustum = shadowCoord.x >= 0.0 && shadowCoord.x <= 1.0 && shadowCoord.y >= 0.0 && shadowCoord.y <= 1.0;
			bool frustumTest = inFrustum && shadowCoord.z <= 1.0;
			if ( frustumTest ) {
				vec2 distribution = texture2D( shadowMap, shadowCoord.xy ).rg;
				float mean = distribution.x;
				float variance = distribution.y * distribution.y;
				#ifdef USE_REVERSED_DEPTH_BUFFER
					float hard_shadow = step( mean, shadowCoord.z );
				#else
					float hard_shadow = step( shadowCoord.z, mean );
				#endif
				
				if ( hard_shadow == 1.0 ) {
					shadow = 1.0;
				} else {
					variance = max( variance, 0.0000001 );
					float d = shadowCoord.z - mean;
					float p_max = variance / ( variance + d * d );
					p_max = clamp( ( p_max - 0.3 ) / 0.65, 0.0, 1.0 );
					shadow = max( hard_shadow, p_max );
				}
			}
			return mix( 1.0, shadow, shadowIntensity );
		}
	#else
		float getShadow( sampler2D shadowMap, vec2 shadowMapSize, float shadowIntensity, float shadowBias, float shadowRadius, vec4 shadowCoord ) {
			float shadow = 1.0;
			shadowCoord.xyz /= shadowCoord.w;
			#ifdef USE_REVERSED_DEPTH_BUFFER
				shadowCoord.z -= shadowBias;
			#else
				shadowCoord.z += shadowBias;
			#endif
			bool inFrustum = shadowCoord.x >= 0.0 && shadowCoord.x <= 1.0 && shadowCoord.y >= 0.0 && shadowCoord.y <= 1.0;
			bool frustumTest = inFrustum && shadowCoord.z <= 1.0;
			if ( frustumTest ) {
				float depth = texture2D( shadowMap, shadowCoord.xy ).r;
				#ifdef USE_REVERSED_DEPTH_BUFFER
					shadow = step( depth, shadowCoord.z );
				#else
					shadow = step( shadowCoord.z, depth );
				#endif
			}
			return mix( 1.0, shadow, shadowIntensity );
		}
	#endif
	#if NUM_SUN_LIGHT_SHADOWS > 0
		float getSunShadow(
			#if defined( SHADOWMAP_TYPE_PCF )
				sampler2DShadow shadowMap,
			#else
				sampler2D shadowMap,
			#endif
			SunLightShadow sunLightShadow,
			int shadowIndex
		) {
			vec4 shadowWorldPosition = vec4( vSunShadowWorldPosition.xyz + vSunShadowWorldNormal * sunLightShadow.shadowNormalBias, 1.0 );
			float viewDepth = vSunShadowWorldPosition.w;
			int cascadeOffset = shadowIndex * SUN_LIGHT_CASCADES;
			float shadow = 1.0;
			for ( int i = SUN_LIGHT_CASCADES - 1; i >= 0; i -- ) {
				vec4 cascade = sunShadowCascade[ cascadeOffset + i ];
				if ( viewDepth >= cascade.x && viewDepth < cascade.y ) {
					float cascadeShadow = getShadow(
						shadowMap,
						sunLightShadow.shadowMapSize,
						sunLightShadow.shadowIntensity,
						sunLightShadow.shadowBias,
						sunLightShadow.shadowRadius,
						sunShadowMatrix[ cascadeOffset + i ] * shadowWorldPosition
					);
					shadow = mix( cascadeShadow, shadow, smoothstep( cascade.z, cascade.y, viewDepth ) );
				}
			}
			return shadow;
		}
	#endif
	#if NUM_POINT_LIGHT_SHADOWS > 0
	#if defined( SHADOWMAP_TYPE_PCF )
	float getPointShadow( samplerCubeShadow shadowMap, vec2 shadowMapSize, float shadowIntensity, float shadowBias, float shadowRadius, vec4 shadowCoord, float shadowCameraNear, float shadowCameraFar ) {
		float shadow = 1.0;
		vec3 lightToPosition = shadowCoord.xyz;
		vec3 bd3D = normalize( lightToPosition );
		vec3 absVec = abs( lightToPosition );
		float viewSpaceZ = max( max( absVec.x, absVec.y ), absVec.z );
		if ( viewSpaceZ - shadowCameraFar <= 0.0 && viewSpaceZ - shadowCameraNear >= 0.0 ) {
			float lightDistance = length( lightToPosition );
			float depthRange = shadowCameraFar - shadowCameraNear;
			#ifdef USE_REVERSED_DEPTH_BUFFER
				float depthA = - shadowCameraNear / depthRange - shadowBias;
				float depthB = shadowCameraNear * shadowCameraFar / ( depthRange * lightDistance );
			#else
				float depthA = shadowCameraFar / depthRange + shadowBias;
				float depthB = - shadowCameraNear * shadowCameraFar / ( depthRange * lightDistance );
			#endif
			float texelSize = shadowRadius / shadowMapSize.x;
			vec3 absDir = abs( bd3D );
			vec3 tangent = absDir.x > absDir.z ? vec3( 0.0, 1.0, 0.0 ) : vec3( 1.0, 0.0, 0.0 );
			tangent = normalize( cross( bd3D, tangent ) );
			vec3 bitangent = cross( bd3D, tangent );
			float phi = interleavedGradientNoise( gl_FragCoord.xy ) * PI2;
			shadow = 0.0;
			for ( int i = 0; i < 5; i ++ ) {
				vec2 offset = vogelDiskSample( i, 5, phi );
				vec3 direction = bd3D + ( tangent * offset.x + bitangent * offset.y ) * texelSize;
				vec3 absDirection = abs( direction );
				float dp = depthA + depthB / max( max( absDirection.x, absDirection.y ), absDirection.z );
				shadow += texture( shadowMap, vec4( direction, dp ) );
			}
			shadow *= 0.2;
		}
		return mix( 1.0, shadow, shadowIntensity );
	}
	#elif defined( SHADOWMAP_TYPE_BASIC )
	float getPointShadow( samplerCube shadowMap, vec2 shadowMapSize, float shadowIntensity, float shadowBias, float shadowRadius, vec4 shadowCoord, float shadowCameraNear, float shadowCameraFar ) {
		float shadow = 1.0;
		vec3 lightToPosition = shadowCoord.xyz;
		vec3 absVec = abs( lightToPosition );
		float viewSpaceZ = max( max( absVec.x, absVec.y ), absVec.z );
		if ( viewSpaceZ - shadowCameraFar <= 0.0 && viewSpaceZ - shadowCameraNear >= 0.0 ) {
			float dp = ( shadowCameraFar * ( viewSpaceZ - shadowCameraNear ) ) / ( viewSpaceZ * ( shadowCameraFar - shadowCameraNear ) );
			dp += shadowBias;
			vec3 bd3D = normalize( lightToPosition );
			float depth = textureCube( shadowMap, bd3D ).r;
			#ifdef USE_REVERSED_DEPTH_BUFFER
				depth = 1.0 - depth;
			#endif
			shadow = step( dp, depth );
		}
		return mix( 1.0, shadow, shadowIntensity );
	}
	#endif
	#endif
#endif`,W_=`#if NUM_SPOT_LIGHT_COORDS > 0
	uniform mat4 spotLightMatrix[ NUM_SPOT_LIGHT_COORDS ];
	varying vec4 vSpotLightCoord[ NUM_SPOT_LIGHT_COORDS ];
#endif
#ifdef USE_SHADOWMAP
	#if NUM_SUN_LIGHT_SHADOWS > 0
		varying vec4 vSunShadowWorldPosition;
		varying vec3 vSunShadowWorldNormal;
	#endif
	#if NUM_DIR_LIGHT_SHADOWS > 0
		uniform mat4 directionalShadowMatrix[ NUM_DIR_LIGHT_SHADOWS ];
		varying vec4 vDirectionalShadowCoord[ NUM_DIR_LIGHT_SHADOWS ];
		struct DirectionalLightShadow {
			float shadowIntensity;
			float shadowBias;
			float shadowNormalBias;
			float shadowRadius;
			vec2 shadowMapSize;
		};
		uniform DirectionalLightShadow directionalLightShadows[ NUM_DIR_LIGHT_SHADOWS ];
	#endif
	#if NUM_SPOT_LIGHT_SHADOWS > 0
		struct SpotLightShadow {
			float shadowIntensity;
			float shadowBias;
			float shadowNormalBias;
			float shadowRadius;
			vec2 shadowMapSize;
		};
		uniform SpotLightShadow spotLightShadows[ NUM_SPOT_LIGHT_SHADOWS ];
	#endif
	#if NUM_POINT_LIGHT_SHADOWS > 0
		uniform mat4 pointShadowMatrix[ NUM_POINT_LIGHT_SHADOWS ];
		varying vec4 vPointShadowCoord[ NUM_POINT_LIGHT_SHADOWS ];
		struct PointLightShadow {
			float shadowIntensity;
			float shadowBias;
			float shadowNormalBias;
			float shadowRadius;
			vec2 shadowMapSize;
			float shadowCameraNear;
			float shadowCameraFar;
		};
		uniform PointLightShadow pointLightShadows[ NUM_POINT_LIGHT_SHADOWS ];
	#endif
#endif`,X_=`#if ( defined( USE_SHADOWMAP ) && ( NUM_DIR_LIGHT_SHADOWS > 0 || NUM_SUN_LIGHT_SHADOWS > 0 || NUM_POINT_LIGHT_SHADOWS > 0 ) ) || ( NUM_SPOT_LIGHT_COORDS > 0 )
	#ifdef HAS_NORMAL
		vec3 shadowWorldNormal = transformNormalByInverseViewMatrix( transformedNormal, viewMatrix );
	#else
		vec3 shadowWorldNormal = vec3( 0.0 );
	#endif
	vec4 shadowWorldPosition;
#endif
#if defined( USE_SHADOWMAP )
	#if NUM_SUN_LIGHT_SHADOWS > 0
		vSunShadowWorldPosition = vec4( worldPosition.xyz, - mvPosition.z );
		vSunShadowWorldNormal = shadowWorldNormal;
	#endif
	#if NUM_DIR_LIGHT_SHADOWS > 0
		#pragma unroll_loop_start
		for ( int i = 0; i < NUM_DIR_LIGHT_SHADOWS; i ++ ) {
			shadowWorldPosition = worldPosition + vec4( shadowWorldNormal * directionalLightShadows[ i ].shadowNormalBias, 0 );
			vDirectionalShadowCoord[ i ] = directionalShadowMatrix[ i ] * shadowWorldPosition;
		}
		#pragma unroll_loop_end
	#endif
	#if NUM_POINT_LIGHT_SHADOWS > 0
		#pragma unroll_loop_start
		for ( int i = 0; i < NUM_POINT_LIGHT_SHADOWS; i ++ ) {
			shadowWorldPosition = worldPosition + vec4( shadowWorldNormal * pointLightShadows[ i ].shadowNormalBias, 0 );
			vPointShadowCoord[ i ] = pointShadowMatrix[ i ] * shadowWorldPosition;
		}
		#pragma unroll_loop_end
	#endif
#endif
#if NUM_SPOT_LIGHT_COORDS > 0
	#pragma unroll_loop_start
	for ( int i = 0; i < NUM_SPOT_LIGHT_COORDS; i ++ ) {
		shadowWorldPosition = worldPosition;
		#if ( defined( USE_SHADOWMAP ) && UNROLLED_LOOP_INDEX < NUM_SPOT_LIGHT_SHADOWS )
			shadowWorldPosition.xyz += shadowWorldNormal * spotLightShadows[ i ].shadowNormalBias;
		#endif
		vSpotLightCoord[ i ] = spotLightMatrix[ i ] * shadowWorldPosition;
	}
	#pragma unroll_loop_end
#endif`,q_=`float getShadowMask() {
	float shadow = 1.0;
	#ifdef USE_SHADOWMAP
	#if NUM_SUN_LIGHT_SHADOWS > 0
	SunLightShadow sunLight;
	#pragma unroll_loop_start
	for ( int i = 0; i < NUM_SUN_LIGHT_SHADOWS; i ++ ) {
		sunLight = sunLightShadows[ i ];
		shadow *= receiveShadow ? getSunShadow( sunShadowMap[ i ], sunLight, UNROLLED_LOOP_INDEX ) : 1.0;
	}
	#pragma unroll_loop_end
	#endif
	#if NUM_DIR_LIGHT_SHADOWS > 0
	DirectionalLightShadow directionalLight;
	#pragma unroll_loop_start
	for ( int i = 0; i < NUM_DIR_LIGHT_SHADOWS; i ++ ) {
		directionalLight = directionalLightShadows[ i ];
		shadow *= receiveShadow ? getShadow( directionalShadowMap[ i ], directionalLight.shadowMapSize, directionalLight.shadowIntensity, directionalLight.shadowBias, directionalLight.shadowRadius, vDirectionalShadowCoord[ i ] ) : 1.0;
	}
	#pragma unroll_loop_end
	#endif
	#if NUM_SPOT_LIGHT_SHADOWS > 0
	SpotLightShadow spotLight;
	#pragma unroll_loop_start
	for ( int i = 0; i < NUM_SPOT_LIGHT_SHADOWS; i ++ ) {
		spotLight = spotLightShadows[ i ];
		shadow *= receiveShadow ? getShadow( spotShadowMap[ i ], spotLight.shadowMapSize, spotLight.shadowIntensity, spotLight.shadowBias, spotLight.shadowRadius, vSpotLightCoord[ i ] ) : 1.0;
	}
	#pragma unroll_loop_end
	#endif
	#if NUM_POINT_LIGHT_SHADOWS > 0 && ( defined( SHADOWMAP_TYPE_PCF ) || defined( SHADOWMAP_TYPE_BASIC ) )
	PointLightShadow pointLight;
	#pragma unroll_loop_start
	for ( int i = 0; i < NUM_POINT_LIGHT_SHADOWS; i ++ ) {
		pointLight = pointLightShadows[ i ];
		shadow *= receiveShadow ? getPointShadow( pointShadowMap[ i ], pointLight.shadowMapSize, pointLight.shadowIntensity, pointLight.shadowBias, pointLight.shadowRadius, vPointShadowCoord[ i ], pointLight.shadowCameraNear, pointLight.shadowCameraFar ) : 1.0;
	}
	#pragma unroll_loop_end
	#endif
	#endif
	return shadow;
}`,Y_=`#ifdef USE_SKINNING
	mat4 boneMatX = getBoneMatrix( skinIndex.x );
	mat4 boneMatY = getBoneMatrix( skinIndex.y );
	mat4 boneMatZ = getBoneMatrix( skinIndex.z );
	mat4 boneMatW = getBoneMatrix( skinIndex.w );
#endif`,K_=`#ifdef USE_SKINNING
	uniform mat4 bindMatrix;
	uniform mat4 bindMatrixInverse;
	uniform highp sampler2D boneTexture;
	mat4 getBoneMatrix( const in float i ) {
		int size = textureSize( boneTexture, 0 ).x;
		int j = int( i ) * 4;
		int x = j % size;
		int y = j / size;
		vec4 v1 = texelFetch( boneTexture, ivec2( x, y ), 0 );
		vec4 v2 = texelFetch( boneTexture, ivec2( x + 1, y ), 0 );
		vec4 v3 = texelFetch( boneTexture, ivec2( x + 2, y ), 0 );
		vec4 v4 = texelFetch( boneTexture, ivec2( x + 3, y ), 0 );
		return mat4( v1, v2, v3, v4 );
	}
#endif`,Z_=`#ifdef USE_SKINNING
	vec4 skinVertex = bindMatrix * vec4( transformed, 1.0 );
	vec4 skinned = vec4( 0.0 );
	skinned += boneMatX * skinVertex * skinWeight.x;
	skinned += boneMatY * skinVertex * skinWeight.y;
	skinned += boneMatZ * skinVertex * skinWeight.z;
	skinned += boneMatW * skinVertex * skinWeight.w;
	transformed = ( bindMatrixInverse * skinned ).xyz;
#endif`,$_=`#ifdef USE_SKINNING
	mat4 skinMatrix = mat4( 0.0 );
	skinMatrix += skinWeight.x * boneMatX;
	skinMatrix += skinWeight.y * boneMatY;
	skinMatrix += skinWeight.z * boneMatZ;
	skinMatrix += skinWeight.w * boneMatW;
	skinMatrix = bindMatrixInverse * skinMatrix * bindMatrix;
	objectNormal = vec4( skinMatrix * vec4( objectNormal, 0.0 ) ).xyz;
	#ifdef USE_TANGENT
		objectTangent = vec4( skinMatrix * vec4( objectTangent, 0.0 ) ).xyz;
	#endif
#endif`,J_=`float specularStrength;
#ifdef USE_SPECULARMAP
	vec4 texelSpecular = texture2D( specularMap, vSpecularMapUv );
	specularStrength = texelSpecular.r;
#else
	specularStrength = 1.0;
#endif`,j_=`#ifdef USE_SPECULARMAP
	uniform sampler2D specularMap;
#endif`,Q_=`#if defined( TONE_MAPPING )
	gl_FragColor.rgb = toneMapping( gl_FragColor.rgb );
#endif`,ty=`#ifndef saturate
#define saturate( a ) clamp( a, 0.0, 1.0 )
#endif
uniform float toneMappingExposure;
vec3 LinearToneMapping( vec3 color ) {
	return saturate( toneMappingExposure * color );
}
vec3 ReinhardToneMapping( vec3 color ) {
	color *= toneMappingExposure;
	return saturate( color / ( vec3( 1.0 ) + color ) );
}
vec3 CineonToneMapping( vec3 color ) {
	color *= toneMappingExposure;
	color = max( vec3( 0.0 ), color - 0.004 );
	return pow( ( color * ( 6.2 * color + 0.5 ) ) / ( color * ( 6.2 * color + 1.7 ) + 0.06 ), vec3( 2.2 ) );
}
vec3 RRTAndODTFit( vec3 v ) {
	vec3 a = v * ( v + 0.0245786 ) - 0.000090537;
	vec3 b = v * ( 0.983729 * v + 0.4329510 ) + 0.238081;
	return a / b;
}
vec3 ACESFilmicToneMapping( vec3 color ) {
	const mat3 ACESInputMat = mat3(
		vec3( 0.59719, 0.07600, 0.02840 ),		vec3( 0.35458, 0.90834, 0.13383 ),
		vec3( 0.04823, 0.01566, 0.83777 )
	);
	const mat3 ACESOutputMat = mat3(
		vec3(  1.60475, -0.10208, -0.00327 ),		vec3( -0.53108,  1.10813, -0.07276 ),
		vec3( -0.07367, -0.00605,  1.07602 )
	);
	color *= toneMappingExposure / 0.6;
	color = ACESInputMat * color;
	color = RRTAndODTFit( color );
	color = ACESOutputMat * color;
	return saturate( color );
}
const mat3 LINEAR_REC2020_TO_LINEAR_SRGB = mat3(
	vec3( 1.6605, - 0.1246, - 0.0182 ),
	vec3( - 0.5876, 1.1329, - 0.1006 ),
	vec3( - 0.0728, - 0.0083, 1.1187 )
);
const mat3 LINEAR_SRGB_TO_LINEAR_REC2020 = mat3(
	vec3( 0.6274, 0.0691, 0.0164 ),
	vec3( 0.3293, 0.9195, 0.0880 ),
	vec3( 0.0433, 0.0113, 0.8956 )
);
vec3 agxDefaultContrastApprox( vec3 x ) {
	vec3 x2 = x * x;
	vec3 x4 = x2 * x2;
	return + 15.5 * x4 * x2
		- 40.14 * x4 * x
		+ 31.96 * x4
		- 6.868 * x2 * x
		+ 0.4298 * x2
		+ 0.1191 * x
		- 0.00232;
}
vec3 AgXToneMapping( vec3 color ) {
	const mat3 AgXInsetMatrix = mat3(
		vec3( 0.856627153315983, 0.137318972929847, 0.11189821299995 ),
		vec3( 0.0951212405381588, 0.761241990602591, 0.0767994186031903 ),
		vec3( 0.0482516061458583, 0.101439036467562, 0.811302368396859 )
	);
	const mat3 AgXOutsetMatrix = mat3(
		vec3( 1.1271005818144368, - 0.1413297634984383, - 0.14132976349843826 ),
		vec3( - 0.11060664309660323, 1.157823702216272, - 0.11060664309660294 ),
		vec3( - 0.016493938717834573, - 0.016493938717834257, 1.2519364065950405 )
	);
	const float AgxMinEv = - 12.47393;	const float AgxMaxEv = 4.026069;
	color *= toneMappingExposure;
	color = LINEAR_SRGB_TO_LINEAR_REC2020 * color;
	color = AgXInsetMatrix * color;
	color = max( color, 1e-10 );	color = log2( color );
	color = ( color - AgxMinEv ) / ( AgxMaxEv - AgxMinEv );
	color = clamp( color, 0.0, 1.0 );
	color = agxDefaultContrastApprox( color );
	color = AgXOutsetMatrix * color;
	color = pow( max( vec3( 0.0 ), color ), vec3( 2.2 ) );
	color = LINEAR_REC2020_TO_LINEAR_SRGB * color;
	color = clamp( color, 0.0, 1.0 );
	return color;
}
vec3 NeutralToneMapping( vec3 color ) {
	const float StartCompression = 0.8 - 0.04;
	const float Desaturation = 0.15;
	color *= toneMappingExposure;
	float x = min( color.r, min( color.g, color.b ) );
	float offset = x < 0.08 ? x - 6.25 * x * x : 0.04;
	color -= offset;
	float peak = max( color.r, max( color.g, color.b ) );
	if ( peak < StartCompression ) return color;
	float d = 1. - StartCompression;
	float newPeak = 1. - d * d / ( peak + d - StartCompression );
	color *= newPeak / peak;
	float g = 1. - 1. / ( Desaturation * ( peak - newPeak ) + 1. );
	return mix( color, vec3( newPeak ), g );
}
vec3 CustomToneMapping( vec3 color ) { return color; }`,ey=`#ifdef USE_TRANSMISSION
	material.transmission = transmission;
	material.transmissionAlpha = 1.0;
	material.thickness = thickness;
	material.attenuationDistance = attenuationDistance;
	material.attenuationColor = attenuationColor;
	#ifdef USE_TRANSMISSIONMAP
		material.transmission *= texture2D( transmissionMap, vTransmissionMapUv ).r;
	#endif
	#ifdef USE_THICKNESSMAP
		material.thickness *= texture2D( thicknessMap, vThicknessMapUv ).g;
	#endif
	vec3 pos = vWorldPosition;
	vec3 v = normalize( cameraPosition - pos );
	vec3 n = transformNormalByInverseViewMatrix( normal, viewMatrix );
	vec4 transmitted = getIBLVolumeRefraction(
		n, v, material.roughness, material.diffuseContribution, material.specularColorBlended, material.specularF90,
		pos, modelMatrix, viewMatrix, projectionMatrix, material.dispersion, material.ior, material.thickness,
		material.attenuationColor, material.attenuationDistance );
	material.transmissionAlpha = mix( material.transmissionAlpha, transmitted.a, material.transmission );
	totalDiffuse = mix( totalDiffuse, transmitted.rgb, material.transmission );
#endif`,ny=`#ifdef USE_TRANSMISSION
	uniform float transmission;
	uniform float thickness;
	uniform float attenuationDistance;
	uniform vec3 attenuationColor;
	#ifdef USE_TRANSMISSIONMAP
		uniform sampler2D transmissionMap;
	#endif
	#ifdef USE_THICKNESSMAP
		uniform sampler2D thicknessMap;
	#endif
	uniform vec2 transmissionSamplerSize;
	uniform sampler2D transmissionSamplerMap;
	uniform mat4 modelMatrix;
	uniform mat4 projectionMatrix;
	varying vec3 vWorldPosition;
	float w0( float a ) {
		return ( 1.0 / 6.0 ) * ( a * ( a * ( - a + 3.0 ) - 3.0 ) + 1.0 );
	}
	float w1( float a ) {
		return ( 1.0 / 6.0 ) * ( a *  a * ( 3.0 * a - 6.0 ) + 4.0 );
	}
	float w2( float a ){
		return ( 1.0 / 6.0 ) * ( a * ( a * ( - 3.0 * a + 3.0 ) + 3.0 ) + 1.0 );
	}
	float w3( float a ) {
		return ( 1.0 / 6.0 ) * ( a * a * a );
	}
	float g0( float a ) {
		return w0( a ) + w1( a );
	}
	float g1( float a ) {
		return w2( a ) + w3( a );
	}
	float h0( float a ) {
		return - 1.0 + w1( a ) / ( w0( a ) + w1( a ) );
	}
	float h1( float a ) {
		return 1.0 + w3( a ) / ( w2( a ) + w3( a ) );
	}
	vec4 bicubic( sampler2D tex, vec2 uv, vec4 texelSize, float lod ) {
		uv = uv * texelSize.zw + 0.5;
		vec2 iuv = floor( uv );
		vec2 fuv = fract( uv );
		float g0x = g0( fuv.x );
		float g1x = g1( fuv.x );
		float h0x = h0( fuv.x );
		float h1x = h1( fuv.x );
		float h0y = h0( fuv.y );
		float h1y = h1( fuv.y );
		vec2 p0 = ( vec2( iuv.x + h0x, iuv.y + h0y ) - 0.5 ) * texelSize.xy;
		vec2 p1 = ( vec2( iuv.x + h1x, iuv.y + h0y ) - 0.5 ) * texelSize.xy;
		vec2 p2 = ( vec2( iuv.x + h0x, iuv.y + h1y ) - 0.5 ) * texelSize.xy;
		vec2 p3 = ( vec2( iuv.x + h1x, iuv.y + h1y ) - 0.5 ) * texelSize.xy;
		return g0( fuv.y ) * ( g0x * textureLod( tex, p0, lod ) + g1x * textureLod( tex, p1, lod ) ) +
			g1( fuv.y ) * ( g0x * textureLod( tex, p2, lod ) + g1x * textureLod( tex, p3, lod ) );
	}
	vec4 textureBicubic( sampler2D sampler, vec2 uv, float lod ) {
		vec2 fLodSize = vec2( textureSize( sampler, int( lod ) ) );
		vec2 cLodSize = vec2( textureSize( sampler, int( lod + 1.0 ) ) );
		vec2 fLodSizeInv = 1.0 / fLodSize;
		vec2 cLodSizeInv = 1.0 / cLodSize;
		vec4 fSample = bicubic( sampler, uv, vec4( fLodSizeInv, fLodSize ), floor( lod ) );
		vec4 cSample = bicubic( sampler, uv, vec4( cLodSizeInv, cLodSize ), ceil( lod ) );
		return mix( fSample, cSample, fract( lod ) );
	}
	vec3 getVolumeTransmissionRay( const in vec3 n, const in vec3 v, const in float thickness, const in float ior, const in mat4 modelMatrix ) {
		vec3 refractionVector = refract( - v, normalize( n ), 1.0 / ior );
		vec3 modelScale;
		modelScale.x = length( vec3( modelMatrix[ 0 ].xyz ) );
		modelScale.y = length( vec3( modelMatrix[ 1 ].xyz ) );
		modelScale.z = length( vec3( modelMatrix[ 2 ].xyz ) );
		return normalize( refractionVector ) * thickness * modelScale;
	}
	float applyIorToRoughness( const in float roughness, const in float ior ) {
		return roughness * clamp( ior * 2.0 - 2.0, 0.0, 1.0 );
	}
	vec4 getTransmissionSample( const in vec2 fragCoord, const in float roughness, const in float ior ) {
		float lod = log2( transmissionSamplerSize.x ) * applyIorToRoughness( roughness, ior );
		return textureBicubic( transmissionSamplerMap, fragCoord.xy, lod );
	}
	vec3 volumeAttenuation( const in float transmissionDistance, const in vec3 attenuationColor, const in float attenuationDistance ) {
		if ( isinf( attenuationDistance ) ) {
			return vec3( 1.0 );
		} else {
			vec3 attenuationCoefficient = -log( attenuationColor ) / attenuationDistance;
			vec3 transmittance = exp( - attenuationCoefficient * transmissionDistance );			return transmittance;
		}
	}
	vec4 getIBLVolumeRefraction( const in vec3 n, const in vec3 v, const in float roughness, const in vec3 diffuseColor,
		const in vec3 specularColor, const in float specularF90, const in vec3 position, const in mat4 modelMatrix,
		const in mat4 viewMatrix, const in mat4 projMatrix, const in float dispersion, const in float ior, const in float thickness,
		const in vec3 attenuationColor, const in float attenuationDistance ) {
		vec4 transmittedLight;
		vec3 transmittance;
		#ifdef USE_DISPERSION
			float halfSpread = ( ior - 1.0 ) * 0.025 * dispersion;
			vec3 iors = vec3( ior - halfSpread, ior, ior + halfSpread );
			for ( int i = 0; i < 3; i ++ ) {
				vec3 transmissionRay = getVolumeTransmissionRay( n, v, thickness, iors[ i ], modelMatrix );
				vec3 refractedRayExit = position + transmissionRay;
				vec4 ndcPos = projMatrix * viewMatrix * vec4( refractedRayExit, 1.0 );
				vec2 refractionCoords = ndcPos.xy / ndcPos.w;
				refractionCoords += 1.0;
				refractionCoords /= 2.0;
				vec4 transmissionSample = getTransmissionSample( refractionCoords, roughness, iors[ i ] );
				transmittedLight[ i ] = transmissionSample[ i ];
				transmittedLight.a += transmissionSample.a;
				transmittance[ i ] = diffuseColor[ i ] * volumeAttenuation( length( transmissionRay ), attenuationColor, attenuationDistance )[ i ];
			}
			transmittedLight.a /= 3.0;
		#else
			vec3 transmissionRay = getVolumeTransmissionRay( n, v, thickness, ior, modelMatrix );
			vec3 refractedRayExit = position + transmissionRay;
			vec4 ndcPos = projMatrix * viewMatrix * vec4( refractedRayExit, 1.0 );
			vec2 refractionCoords = ndcPos.xy / ndcPos.w;
			refractionCoords += 1.0;
			refractionCoords /= 2.0;
			transmittedLight = getTransmissionSample( refractionCoords, roughness, ior );
			transmittance = diffuseColor * volumeAttenuation( length( transmissionRay ), attenuationColor, attenuationDistance );
		#endif
		vec3 attenuatedColor = transmittance * transmittedLight.rgb;
		vec3 F = EnvironmentBRDF( n, v, specularColor, specularF90, roughness );
		float transmittanceFactor = ( transmittance.r + transmittance.g + transmittance.b ) / 3.0;
		return vec4( ( 1.0 - F ) * attenuatedColor, 1.0 - ( 1.0 - transmittedLight.a ) * transmittanceFactor );
	}
#endif`,iy=`#if defined( USE_UV ) || defined( USE_ANISOTROPY )
	varying vec2 vUv;
#endif
#ifdef USE_MAP
	varying vec2 vMapUv;
#endif
#ifdef USE_ALPHAMAP
	varying vec2 vAlphaMapUv;
#endif
#ifdef USE_LIGHTMAP
	varying vec2 vLightMapUv;
#endif
#ifdef USE_AOMAP
	varying vec2 vAoMapUv;
#endif
#ifdef USE_BUMPMAP
	varying vec2 vBumpMapUv;
#endif
#ifdef USE_NORMALMAP
	varying vec2 vNormalMapUv;
#endif
#ifdef USE_EMISSIVEMAP
	varying vec2 vEmissiveMapUv;
#endif
#ifdef USE_METALNESSMAP
	varying vec2 vMetalnessMapUv;
#endif
#ifdef USE_ROUGHNESSMAP
	varying vec2 vRoughnessMapUv;
#endif
#ifdef USE_DIFFUSE_ROUGHNESSMAP
	varying vec2 vDiffuseRoughnessMapUv;
#endif
#ifdef USE_ANISOTROPYMAP
	varying vec2 vAnisotropyMapUv;
#endif
#ifdef USE_CLEARCOATMAP
	varying vec2 vClearcoatMapUv;
#endif
#ifdef USE_CLEARCOAT_NORMALMAP
	varying vec2 vClearcoatNormalMapUv;
#endif
#ifdef USE_CLEARCOAT_ROUGHNESSMAP
	varying vec2 vClearcoatRoughnessMapUv;
#endif
#ifdef USE_IRIDESCENCEMAP
	varying vec2 vIridescenceMapUv;
#endif
#ifdef USE_IRIDESCENCE_THICKNESSMAP
	varying vec2 vIridescenceThicknessMapUv;
#endif
#ifdef USE_SHEEN_COLORMAP
	varying vec2 vSheenColorMapUv;
#endif
#ifdef USE_SHEEN_ROUGHNESSMAP
	varying vec2 vSheenRoughnessMapUv;
#endif
#ifdef USE_SPECULARMAP
	varying vec2 vSpecularMapUv;
#endif
#ifdef USE_SPECULAR_COLORMAP
	varying vec2 vSpecularColorMapUv;
#endif
#ifdef USE_SPECULAR_INTENSITYMAP
	varying vec2 vSpecularIntensityMapUv;
#endif
#ifdef USE_TRANSMISSIONMAP
	uniform mat3 transmissionMapTransform;
	varying vec2 vTransmissionMapUv;
#endif
#ifdef USE_THICKNESSMAP
	uniform mat3 thicknessMapTransform;
	varying vec2 vThicknessMapUv;
#endif`,sy=`#if defined( USE_UV ) || defined( USE_ANISOTROPY )
	varying vec2 vUv;
#endif
#ifdef USE_MAP
	uniform mat3 mapTransform;
	varying vec2 vMapUv;
#endif
#ifdef USE_ALPHAMAP
	uniform mat3 alphaMapTransform;
	varying vec2 vAlphaMapUv;
#endif
#ifdef USE_LIGHTMAP
	uniform mat3 lightMapTransform;
	varying vec2 vLightMapUv;
#endif
#ifdef USE_AOMAP
	uniform mat3 aoMapTransform;
	varying vec2 vAoMapUv;
#endif
#ifdef USE_BUMPMAP
	uniform mat3 bumpMapTransform;
	varying vec2 vBumpMapUv;
#endif
#ifdef USE_NORMALMAP
	uniform mat3 normalMapTransform;
	varying vec2 vNormalMapUv;
#endif
#ifdef USE_DISPLACEMENTMAP
	uniform mat3 displacementMapTransform;
	varying vec2 vDisplacementMapUv;
#endif
#ifdef USE_EMISSIVEMAP
	uniform mat3 emissiveMapTransform;
	varying vec2 vEmissiveMapUv;
#endif
#ifdef USE_METALNESSMAP
	uniform mat3 metalnessMapTransform;
	varying vec2 vMetalnessMapUv;
#endif
#ifdef USE_ROUGHNESSMAP
	uniform mat3 roughnessMapTransform;
	varying vec2 vRoughnessMapUv;
#endif
#ifdef USE_DIFFUSE_ROUGHNESSMAP
	uniform mat3 diffuseRoughnessMapTransform;
	varying vec2 vDiffuseRoughnessMapUv;
#endif
#ifdef USE_ANISOTROPYMAP
	uniform mat3 anisotropyMapTransform;
	varying vec2 vAnisotropyMapUv;
#endif
#ifdef USE_CLEARCOATMAP
	uniform mat3 clearcoatMapTransform;
	varying vec2 vClearcoatMapUv;
#endif
#ifdef USE_CLEARCOAT_NORMALMAP
	uniform mat3 clearcoatNormalMapTransform;
	varying vec2 vClearcoatNormalMapUv;
#endif
#ifdef USE_CLEARCOAT_ROUGHNESSMAP
	uniform mat3 clearcoatRoughnessMapTransform;
	varying vec2 vClearcoatRoughnessMapUv;
#endif
#ifdef USE_SHEEN_COLORMAP
	uniform mat3 sheenColorMapTransform;
	varying vec2 vSheenColorMapUv;
#endif
#ifdef USE_SHEEN_ROUGHNESSMAP
	uniform mat3 sheenRoughnessMapTransform;
	varying vec2 vSheenRoughnessMapUv;
#endif
#ifdef USE_IRIDESCENCEMAP
	uniform mat3 iridescenceMapTransform;
	varying vec2 vIridescenceMapUv;
#endif
#ifdef USE_IRIDESCENCE_THICKNESSMAP
	uniform mat3 iridescenceThicknessMapTransform;
	varying vec2 vIridescenceThicknessMapUv;
#endif
#ifdef USE_SPECULARMAP
	uniform mat3 specularMapTransform;
	varying vec2 vSpecularMapUv;
#endif
#ifdef USE_SPECULAR_COLORMAP
	uniform mat3 specularColorMapTransform;
	varying vec2 vSpecularColorMapUv;
#endif
#ifdef USE_SPECULAR_INTENSITYMAP
	uniform mat3 specularIntensityMapTransform;
	varying vec2 vSpecularIntensityMapUv;
#endif
#ifdef USE_TRANSMISSIONMAP
	uniform mat3 transmissionMapTransform;
	varying vec2 vTransmissionMapUv;
#endif
#ifdef USE_THICKNESSMAP
	uniform mat3 thicknessMapTransform;
	varying vec2 vThicknessMapUv;
#endif`,ry=`#if defined( USE_UV ) || defined( USE_ANISOTROPY )
	vUv = vec3( uv, 1 ).xy;
#endif
#ifdef USE_MAP
	vMapUv = ( mapTransform * vec3( MAP_UV, 1 ) ).xy;
#endif
#ifdef USE_ALPHAMAP
	vAlphaMapUv = ( alphaMapTransform * vec3( ALPHAMAP_UV, 1 ) ).xy;
#endif
#ifdef USE_LIGHTMAP
	vLightMapUv = ( lightMapTransform * vec3( LIGHTMAP_UV, 1 ) ).xy;
#endif
#ifdef USE_AOMAP
	vAoMapUv = ( aoMapTransform * vec3( AOMAP_UV, 1 ) ).xy;
#endif
#ifdef USE_BUMPMAP
	vBumpMapUv = ( bumpMapTransform * vec3( BUMPMAP_UV, 1 ) ).xy;
#endif
#ifdef USE_NORMALMAP
	vNormalMapUv = ( normalMapTransform * vec3( NORMALMAP_UV, 1 ) ).xy;
#endif
#ifdef USE_DISPLACEMENTMAP
	vDisplacementMapUv = ( displacementMapTransform * vec3( DISPLACEMENTMAP_UV, 1 ) ).xy;
#endif
#ifdef USE_EMISSIVEMAP
	vEmissiveMapUv = ( emissiveMapTransform * vec3( EMISSIVEMAP_UV, 1 ) ).xy;
#endif
#ifdef USE_METALNESSMAP
	vMetalnessMapUv = ( metalnessMapTransform * vec3( METALNESSMAP_UV, 1 ) ).xy;
#endif
#ifdef USE_ROUGHNESSMAP
	vRoughnessMapUv = ( roughnessMapTransform * vec3( ROUGHNESSMAP_UV, 1 ) ).xy;
#endif
#ifdef USE_DIFFUSE_ROUGHNESSMAP
	vDiffuseRoughnessMapUv = ( diffuseRoughnessMapTransform * vec3( DIFFUSE_ROUGHNESSMAP_UV, 1 ) ).xy;
#endif
#ifdef USE_ANISOTROPYMAP
	vAnisotropyMapUv = ( anisotropyMapTransform * vec3( ANISOTROPYMAP_UV, 1 ) ).xy;
#endif
#ifdef USE_CLEARCOATMAP
	vClearcoatMapUv = ( clearcoatMapTransform * vec3( CLEARCOATMAP_UV, 1 ) ).xy;
#endif
#ifdef USE_CLEARCOAT_NORMALMAP
	vClearcoatNormalMapUv = ( clearcoatNormalMapTransform * vec3( CLEARCOAT_NORMALMAP_UV, 1 ) ).xy;
#endif
#ifdef USE_CLEARCOAT_ROUGHNESSMAP
	vClearcoatRoughnessMapUv = ( clearcoatRoughnessMapTransform * vec3( CLEARCOAT_ROUGHNESSMAP_UV, 1 ) ).xy;
#endif
#ifdef USE_IRIDESCENCEMAP
	vIridescenceMapUv = ( iridescenceMapTransform * vec3( IRIDESCENCEMAP_UV, 1 ) ).xy;
#endif
#ifdef USE_IRIDESCENCE_THICKNESSMAP
	vIridescenceThicknessMapUv = ( iridescenceThicknessMapTransform * vec3( IRIDESCENCE_THICKNESSMAP_UV, 1 ) ).xy;
#endif
#ifdef USE_SHEEN_COLORMAP
	vSheenColorMapUv = ( sheenColorMapTransform * vec3( SHEEN_COLORMAP_UV, 1 ) ).xy;
#endif
#ifdef USE_SHEEN_ROUGHNESSMAP
	vSheenRoughnessMapUv = ( sheenRoughnessMapTransform * vec3( SHEEN_ROUGHNESSMAP_UV, 1 ) ).xy;
#endif
#ifdef USE_SPECULARMAP
	vSpecularMapUv = ( specularMapTransform * vec3( SPECULARMAP_UV, 1 ) ).xy;
#endif
#ifdef USE_SPECULAR_COLORMAP
	vSpecularColorMapUv = ( specularColorMapTransform * vec3( SPECULAR_COLORMAP_UV, 1 ) ).xy;
#endif
#ifdef USE_SPECULAR_INTENSITYMAP
	vSpecularIntensityMapUv = ( specularIntensityMapTransform * vec3( SPECULAR_INTENSITYMAP_UV, 1 ) ).xy;
#endif
#ifdef USE_TRANSMISSIONMAP
	vTransmissionMapUv = ( transmissionMapTransform * vec3( TRANSMISSIONMAP_UV, 1 ) ).xy;
#endif
#ifdef USE_THICKNESSMAP
	vThicknessMapUv = ( thicknessMapTransform * vec3( THICKNESSMAP_UV, 1 ) ).xy;
#endif`,oy=`#if defined( USE_ENVMAP ) || defined( DISTANCE ) || defined ( USE_SHADOWMAP ) || defined ( USE_TRANSMISSION ) || NUM_SPOT_LIGHT_COORDS > 0
	vec4 worldPosition = vec4( transformed, 1.0 );
	#ifdef USE_BATCHING
		worldPosition = batchingMatrix * worldPosition;
	#endif
	#ifdef USE_INSTANCING
		worldPosition = instanceMatrix * worldPosition;
	#endif
	worldPosition = modelMatrix * worldPosition;
#endif`,ay=`varying vec2 vUv;
uniform mat3 uvTransform;
void main() {
	vUv = ( uvTransform * vec3( uv, 1 ) ).xy;
	gl_Position = vec4( position.xy, 1.0, 1.0 );
}`,cy=`uniform sampler2D t2D;
uniform float backgroundIntensity;
varying vec2 vUv;
void main() {
	vec4 texColor = texture2D( t2D, vUv );
	#ifdef DECODE_VIDEO_TEXTURE
		texColor = vec4( mix( pow( texColor.rgb * 0.9478672986 + vec3( 0.0521327014 ), vec3( 2.4 ) ), texColor.rgb * 0.0773993808, vec3( lessThanEqual( texColor.rgb, vec3( 0.04045 ) ) ) ), texColor.w );
	#endif
	texColor.rgb *= backgroundIntensity;
	gl_FragColor = texColor;
	#include <tonemapping_fragment>
	#include <colorspace_fragment>
}`,ly=`varying vec3 vWorldDirection;
#include <common>
void main() {
	vWorldDirection = transformDirection( position, modelMatrix );
	#include <begin_vertex>
	#include <project_vertex>
	gl_Position.z = gl_Position.w;
}`,hy=`uniform float backgroundBlurriness;
uniform float backgroundIntensity;
uniform mat3 backgroundRotation;
varying vec3 vWorldDirection;
#include <envmap_common_pars_fragment>
void main() {
	#ifdef ENVMAP_TYPE_PMREM
		vec4 texColor = textureLod( envMap, backgroundRotation * vWorldDirection, roughnessToMip( backgroundBlurriness ) );
	#else
		vec4 texColor = textureCube( envMap, backgroundRotation * vWorldDirection );
	#endif
	texColor.rgb *= backgroundIntensity;
	gl_FragColor = texColor;
	#include <tonemapping_fragment>
	#include <colorspace_fragment>
}`,uy=`varying vec3 vWorldDirection;
#include <common>
void main() {
	vWorldDirection = transformDirection( position, modelMatrix );
	#include <begin_vertex>
	#include <project_vertex>
	gl_Position.z = gl_Position.w;
}`,dy=`uniform samplerCube tCube;
uniform float tFlip;
uniform float opacity;
varying vec3 vWorldDirection;
void main() {
	vec4 texColor = textureCube( tCube, vec3( tFlip * vWorldDirection.x, vWorldDirection.yz ) );
	gl_FragColor = texColor;
	gl_FragColor.a *= opacity;
	#include <tonemapping_fragment>
	#include <colorspace_fragment>
}`,fy=`#include <common>
#include <batching_pars_vertex>
#include <uv_pars_vertex>
#include <displacementmap_pars_vertex>
#include <morphtarget_pars_vertex>
#include <skinning_pars_vertex>
#include <logdepthbuf_pars_vertex>
#include <clipping_planes_pars_vertex>
varying vec2 vHighPrecisionZW;
void main() {
	#include <uv_vertex>
	#include <batching_vertex>
	#include <skinbase_vertex>
	#include <morphinstance_vertex>
	#ifdef USE_DISPLACEMENTMAP
		#include <beginnormal_vertex>
		#include <morphnormal_vertex>
		#include <skinnormal_vertex>
	#endif
	#include <begin_vertex>
	#include <morphtarget_vertex>
	#include <skinning_vertex>
	#include <displacementmap_vertex>
	#include <project_vertex>
	#include <logdepthbuf_vertex>
	#include <clipping_planes_vertex>
	vHighPrecisionZW = gl_Position.zw;
}`,py=`#if DEPTH_PACKING == 3200
	uniform float opacity;
#endif
#include <common>
#include <packing>
#include <uv_pars_fragment>
#include <map_pars_fragment>
#include <alphamap_pars_fragment>
#include <alphatest_pars_fragment>
#include <alphahash_pars_fragment>
#include <logdepthbuf_pars_fragment>
#include <clipping_planes_pars_fragment>
varying vec2 vHighPrecisionZW;
void main() {
	vec4 diffuseColor = vec4( 1.0 );
	#include <clipping_planes_fragment>
	#if DEPTH_PACKING == 3200
		diffuseColor.a = opacity;
	#endif
	#include <map_fragment>
	#include <alphamap_fragment>
	#include <alphatest_fragment>
	#include <alphahash_fragment>
	#include <logdepthbuf_fragment>
	#ifdef USE_REVERSED_DEPTH_BUFFER
		float fragCoordZ = vHighPrecisionZW[ 0 ] / vHighPrecisionZW[ 1 ];
	#else
		float fragCoordZ = 0.5 * vHighPrecisionZW[ 0 ] / vHighPrecisionZW[ 1 ] + 0.5;
	#endif
	#if DEPTH_PACKING == 3200
		gl_FragColor = vec4( vec3( 1.0 - fragCoordZ ), opacity );
	#elif DEPTH_PACKING == 3201
		gl_FragColor = packDepthToRGBA( fragCoordZ );
	#elif DEPTH_PACKING == 3202
		gl_FragColor = vec4( packDepthToRGB( fragCoordZ ), 1.0 );
	#elif DEPTH_PACKING == 3203
		gl_FragColor = vec4( packDepthToRG( fragCoordZ ), 0.0, 1.0 );
	#endif
}`,my=`#define DISTANCE
varying vec3 vWorldPosition;
#include <common>
#include <batching_pars_vertex>
#include <uv_pars_vertex>
#include <displacementmap_pars_vertex>
#include <morphtarget_pars_vertex>
#include <skinning_pars_vertex>
#include <clipping_planes_pars_vertex>
void main() {
	#include <uv_vertex>
	#include <batching_vertex>
	#include <skinbase_vertex>
	#include <morphinstance_vertex>
	#ifdef USE_DISPLACEMENTMAP
		#include <beginnormal_vertex>
		#include <morphnormal_vertex>
		#include <skinnormal_vertex>
	#endif
	#include <begin_vertex>
	#include <morphtarget_vertex>
	#include <skinning_vertex>
	#include <displacementmap_vertex>
	#include <project_vertex>
	#include <worldpos_vertex>
	#include <clipping_planes_vertex>
	vWorldPosition = worldPosition.xyz;
}`,gy=`#define DISTANCE
uniform vec3 referencePosition;
uniform float nearDistance;
uniform float farDistance;
varying vec3 vWorldPosition;
#include <common>
#include <uv_pars_fragment>
#include <map_pars_fragment>
#include <alphamap_pars_fragment>
#include <alphatest_pars_fragment>
#include <alphahash_pars_fragment>
#include <clipping_planes_pars_fragment>
void main() {
	vec4 diffuseColor = vec4( 1.0 );
	#include <clipping_planes_fragment>
	#include <map_fragment>
	#include <alphamap_fragment>
	#include <alphatest_fragment>
	#include <alphahash_fragment>
	float dist = length( vWorldPosition - referencePosition );
	dist = ( dist - nearDistance ) / ( farDistance - nearDistance );
	dist = saturate( dist );
	gl_FragColor = vec4( dist, 0.0, 0.0, 1.0 );
}`,xy=`varying vec3 vWorldDirection;
#include <common>
void main() {
	vWorldDirection = transformDirection( position, modelMatrix );
	#include <begin_vertex>
	#include <project_vertex>
}`,_y=`uniform sampler2D tEquirect;
varying vec3 vWorldDirection;
#include <common>
void main() {
	vec3 direction = normalize( vWorldDirection );
	vec2 sampleUV = equirectUv( direction );
	gl_FragColor = texture2D( tEquirect, sampleUV );
	#include <tonemapping_fragment>
	#include <colorspace_fragment>
}`,yy=`uniform float scale;
attribute float lineDistance;
varying float vLineDistance;
#include <common>
#include <uv_pars_vertex>
#include <color_pars_vertex>
#include <fog_pars_vertex>
#include <morphtarget_pars_vertex>
#include <logdepthbuf_pars_vertex>
#include <clipping_planes_pars_vertex>
void main() {
	vLineDistance = scale * lineDistance;
	#include <uv_vertex>
	#include <color_vertex>
	#include <morphinstance_vertex>
	#include <morphcolor_vertex>
	#include <begin_vertex>
	#include <morphtarget_vertex>
	#include <project_vertex>
	#include <logdepthbuf_vertex>
	#include <clipping_planes_vertex>
	#include <fog_vertex>
}`,vy=`uniform vec3 diffuse;
uniform float opacity;
uniform float dashSize;
uniform float totalSize;
varying float vLineDistance;
#include <common>
#include <color_pars_fragment>
#include <uv_pars_fragment>
#include <map_pars_fragment>
#include <fog_pars_fragment>
#include <logdepthbuf_pars_fragment>
#include <clipping_planes_pars_fragment>
void main() {
	vec4 diffuseColor = vec4( diffuse, opacity );
	#include <clipping_planes_fragment>
	if ( mod( vLineDistance, totalSize ) > dashSize ) {
		discard;
	}
	vec3 outgoingLight = vec3( 0.0 );
	#include <logdepthbuf_fragment>
	#include <map_fragment>
	#include <color_fragment>
	outgoingLight = diffuseColor.rgb;
	#include <opaque_fragment>
	#include <tonemapping_fragment>
	#include <colorspace_fragment>
	#include <fog_fragment>
	#include <premultiplied_alpha_fragment>
}`,My=`#include <common>
#include <batching_pars_vertex>
#include <uv_pars_vertex>
#include <envmap_pars_vertex>
#include <color_pars_vertex>
#include <fog_pars_vertex>
#include <morphtarget_pars_vertex>
#include <skinning_pars_vertex>
#include <logdepthbuf_pars_vertex>
#include <clipping_planes_pars_vertex>
void main() {
	#include <uv_vertex>
	#include <color_vertex>
	#include <morphinstance_vertex>
	#include <morphcolor_vertex>
	#include <batching_vertex>
	#if defined ( USE_ENVMAP ) || defined ( USE_SKINNING )
		#include <beginnormal_vertex>
		#include <morphnormal_vertex>
		#include <skinbase_vertex>
		#include <skinnormal_vertex>
		#include <defaultnormal_vertex>
	#endif
	#include <begin_vertex>
	#include <morphtarget_vertex>
	#include <skinning_vertex>
	#include <project_vertex>
	#include <logdepthbuf_vertex>
	#include <clipping_planes_vertex>
	#include <worldpos_vertex>
	#include <envmap_vertex>
	#include <fog_vertex>
}`,by=`uniform vec3 diffuse;
uniform float opacity;
#ifndef FLAT_SHADED
	varying vec3 vNormal;
#endif
#include <common>
#include <dithering_pars_fragment>
#include <color_pars_fragment>
#include <uv_pars_fragment>
#include <map_pars_fragment>
#include <alphamap_pars_fragment>
#include <alphatest_pars_fragment>
#include <alphahash_pars_fragment>
#include <aomap_pars_fragment>
#include <lightmap_pars_fragment>
#include <envmap_common_pars_fragment>
#include <envmap_pars_fragment>
#include <fog_pars_fragment>
#include <specularmap_pars_fragment>
#include <logdepthbuf_pars_fragment>
#include <clipping_planes_pars_fragment>
void main() {
	vec4 diffuseColor = vec4( diffuse, opacity );
	#include <clipping_planes_fragment>
	#include <logdepthbuf_fragment>
	#include <map_fragment>
	#include <color_fragment>
	#include <alphamap_fragment>
	#include <alphatest_fragment>
	#include <alphahash_fragment>
	#include <specularmap_fragment>
	ReflectedLight reflectedLight = ReflectedLight( vec3( 0.0 ), vec3( 0.0 ), vec3( 0.0 ), vec3( 0.0 ) );
	#ifdef USE_LIGHTMAP
		vec4 lightMapTexel = texture2D( lightMap, vLightMapUv );
		reflectedLight.indirectDiffuse += lightMapTexel.rgb * lightMapIntensity * RECIPROCAL_PI;
	#else
		reflectedLight.indirectDiffuse += vec3( 1.0 );
	#endif
	#include <aomap_fragment>
	reflectedLight.indirectDiffuse *= diffuseColor.rgb;
	vec3 outgoingLight = reflectedLight.indirectDiffuse;
	#include <envmap_fragment>
	#include <opaque_fragment>
	#include <tonemapping_fragment>
	#include <colorspace_fragment>
	#include <fog_fragment>
	#include <premultiplied_alpha_fragment>
	#include <dithering_fragment>
}`,Sy=`#define LAMBERT
varying vec3 vViewPosition;
#include <common>
#include <batching_pars_vertex>
#include <uv_pars_vertex>
#include <displacementmap_pars_vertex>
#include <envmap_pars_vertex>
#include <color_pars_vertex>
#include <fog_pars_vertex>
#include <normal_pars_vertex>
#include <morphtarget_pars_vertex>
#include <skinning_pars_vertex>
#include <shadowmap_pars_vertex>
#include <logdepthbuf_pars_vertex>
#include <clipping_planes_pars_vertex>
void main() {
	#include <uv_vertex>
	#include <color_vertex>
	#include <morphinstance_vertex>
	#include <morphcolor_vertex>
	#include <batching_vertex>
	#include <beginnormal_vertex>
	#include <morphnormal_vertex>
	#include <skinbase_vertex>
	#include <skinnormal_vertex>
	#include <defaultnormal_vertex>
	#include <normal_vertex>
	#include <begin_vertex>
	#include <morphtarget_vertex>
	#include <skinning_vertex>
	#include <displacementmap_vertex>
	#include <project_vertex>
	#include <logdepthbuf_vertex>
	#include <clipping_planes_vertex>
	vViewPosition = - mvPosition.xyz;
	#include <worldpos_vertex>
	#include <envmap_vertex>
	#include <shadowmap_vertex>
	#include <fog_vertex>
}`,Ty=`#define LAMBERT
uniform vec3 diffuse;
uniform vec3 emissive;
uniform float opacity;
#include <common>
#include <dithering_pars_fragment>
#include <color_pars_fragment>
#include <uv_pars_fragment>
#include <map_pars_fragment>
#include <alphamap_pars_fragment>
#include <alphatest_pars_fragment>
#include <alphahash_pars_fragment>
#include <aomap_pars_fragment>
#include <lightmap_pars_fragment>
#include <emissivemap_pars_fragment>
#include <envmap_common_pars_fragment>
#include <envmap_pars_fragment>
#include <envmap_physical_pars_fragment>
#include <fog_pars_fragment>
#include <bsdfs>
#include <lights_pars_begin>
#include <normal_pars_fragment>
#include <lights_lambert_pars_fragment>
#include <shadowmap_pars_fragment>
#include <bumpmap_pars_fragment>
#include <normalmap_pars_fragment>
#include <specularmap_pars_fragment>
#include <logdepthbuf_pars_fragment>
#include <clipping_planes_pars_fragment>
void main() {
	vec4 diffuseColor = vec4( diffuse, opacity );
	#include <clipping_planes_fragment>
	ReflectedLight reflectedLight = ReflectedLight( vec3( 0.0 ), vec3( 0.0 ), vec3( 0.0 ), vec3( 0.0 ) );
	vec3 totalEmissiveRadiance = emissive;
	#include <logdepthbuf_fragment>
	#include <map_fragment>
	#include <color_fragment>
	#include <alphamap_fragment>
	#include <alphatest_fragment>
	#include <alphahash_fragment>
	#include <specularmap_fragment>
	#include <normal_fragment_begin>
	#include <normal_fragment_maps>
	#include <emissivemap_fragment>
	#include <lights_lambert_fragment>
	#include <lights_fragment_begin>
	#include <lights_fragment_maps>
	#include <lights_fragment_end>
	#include <aomap_fragment>
	vec3 outgoingLight = reflectedLight.directDiffuse + reflectedLight.indirectDiffuse + totalEmissiveRadiance;
	#include <envmap_fragment>
	#include <opaque_fragment>
	#include <tonemapping_fragment>
	#include <colorspace_fragment>
	#include <fog_fragment>
	#include <premultiplied_alpha_fragment>
	#include <dithering_fragment>
}`,wy=`#define MATCAP
varying vec3 vViewPosition;
#include <common>
#include <batching_pars_vertex>
#include <uv_pars_vertex>
#include <color_pars_vertex>
#include <displacementmap_pars_vertex>
#include <fog_pars_vertex>
#include <normal_pars_vertex>
#include <morphtarget_pars_vertex>
#include <skinning_pars_vertex>
#include <logdepthbuf_pars_vertex>
#include <clipping_planes_pars_vertex>
void main() {
	#include <uv_vertex>
	#include <color_vertex>
	#include <morphinstance_vertex>
	#include <morphcolor_vertex>
	#include <batching_vertex>
	#include <beginnormal_vertex>
	#include <morphnormal_vertex>
	#include <skinbase_vertex>
	#include <skinnormal_vertex>
	#include <defaultnormal_vertex>
	#include <normal_vertex>
	#include <begin_vertex>
	#include <morphtarget_vertex>
	#include <skinning_vertex>
	#include <displacementmap_vertex>
	#include <project_vertex>
	#include <logdepthbuf_vertex>
	#include <clipping_planes_vertex>
	#include <fog_vertex>
	vViewPosition = - mvPosition.xyz;
}`,Ey=`#define MATCAP
uniform vec3 diffuse;
uniform float opacity;
uniform sampler2D matcap;
varying vec3 vViewPosition;
#include <common>
#include <dithering_pars_fragment>
#include <color_pars_fragment>
#include <uv_pars_fragment>
#include <map_pars_fragment>
#include <alphamap_pars_fragment>
#include <alphatest_pars_fragment>
#include <alphahash_pars_fragment>
#include <fog_pars_fragment>
#include <normal_pars_fragment>
#include <bumpmap_pars_fragment>
#include <normalmap_pars_fragment>
#include <logdepthbuf_pars_fragment>
#include <clipping_planes_pars_fragment>
void main() {
	vec4 diffuseColor = vec4( diffuse, opacity );
	#include <clipping_planes_fragment>
	#include <logdepthbuf_fragment>
	#include <map_fragment>
	#include <color_fragment>
	#include <alphamap_fragment>
	#include <alphatest_fragment>
	#include <alphahash_fragment>
	#include <normal_fragment_begin>
	#include <normal_fragment_maps>
	vec3 viewDir = normalize( vViewPosition );
	vec3 x = normalize( vec3( viewDir.z, 0.0, - viewDir.x ) );
	vec3 y = cross( viewDir, x );
	vec2 uv = vec2( dot( x, normal ), dot( y, normal ) ) * 0.495 + 0.5;
	#ifdef USE_MATCAP
		vec4 matcapColor = texture2D( matcap, uv );
	#else
		vec4 matcapColor = vec4( vec3( mix( 0.2, 0.8, uv.y ) ), 1.0 );
	#endif
	vec3 outgoingLight = diffuseColor.rgb * matcapColor.rgb;
	#include <opaque_fragment>
	#include <tonemapping_fragment>
	#include <colorspace_fragment>
	#include <fog_fragment>
	#include <premultiplied_alpha_fragment>
	#include <dithering_fragment>
}`,Ay=`#define NORMAL
#if defined( FLAT_SHADED ) || defined( USE_BUMPMAP ) || defined( USE_NORMALMAP_TANGENTSPACE )
	varying vec3 vViewPosition;
#endif
#include <common>
#include <batching_pars_vertex>
#include <uv_pars_vertex>
#include <displacementmap_pars_vertex>
#include <normal_pars_vertex>
#include <morphtarget_pars_vertex>
#include <skinning_pars_vertex>
#include <logdepthbuf_pars_vertex>
#include <clipping_planes_pars_vertex>
void main() {
	#include <uv_vertex>
	#include <batching_vertex>
	#include <beginnormal_vertex>
	#include <morphinstance_vertex>
	#include <morphnormal_vertex>
	#include <skinbase_vertex>
	#include <skinnormal_vertex>
	#include <defaultnormal_vertex>
	#include <normal_vertex>
	#include <begin_vertex>
	#include <morphtarget_vertex>
	#include <skinning_vertex>
	#include <displacementmap_vertex>
	#include <project_vertex>
	#include <logdepthbuf_vertex>
	#include <clipping_planes_vertex>
#if defined( FLAT_SHADED ) || defined( USE_BUMPMAP ) || defined( USE_NORMALMAP_TANGENTSPACE )
	vViewPosition = - mvPosition.xyz;
#endif
}`,Ry=`#define NORMAL
uniform float opacity;
#if defined( FLAT_SHADED ) || defined( USE_BUMPMAP ) || defined( USE_NORMALMAP_TANGENTSPACE )
	varying vec3 vViewPosition;
#endif
#include <uv_pars_fragment>
#include <normal_pars_fragment>
#include <bumpmap_pars_fragment>
#include <normalmap_pars_fragment>
#include <logdepthbuf_pars_fragment>
#include <clipping_planes_pars_fragment>
void main() {
	vec4 diffuseColor = vec4( 0.0, 0.0, 0.0, opacity );
	#include <clipping_planes_fragment>
	#include <logdepthbuf_fragment>
	#include <normal_fragment_begin>
	#include <normal_fragment_maps>
	gl_FragColor = vec4( normalize( normal ) * 0.5 + 0.5, diffuseColor.a );
	#ifdef OPAQUE
		gl_FragColor.a = 1.0;
	#endif
}`,Cy=`#define PHONG
varying vec3 vViewPosition;
#include <common>
#include <batching_pars_vertex>
#include <uv_pars_vertex>
#include <displacementmap_pars_vertex>
#include <envmap_pars_vertex>
#include <color_pars_vertex>
#include <fog_pars_vertex>
#include <normal_pars_vertex>
#include <morphtarget_pars_vertex>
#include <skinning_pars_vertex>
#include <shadowmap_pars_vertex>
#include <logdepthbuf_pars_vertex>
#include <clipping_planes_pars_vertex>
void main() {
	#include <uv_vertex>
	#include <color_vertex>
	#include <morphcolor_vertex>
	#include <batching_vertex>
	#include <beginnormal_vertex>
	#include <morphinstance_vertex>
	#include <morphnormal_vertex>
	#include <skinbase_vertex>
	#include <skinnormal_vertex>
	#include <defaultnormal_vertex>
	#include <normal_vertex>
	#include <begin_vertex>
	#include <morphtarget_vertex>
	#include <skinning_vertex>
	#include <displacementmap_vertex>
	#include <project_vertex>
	#include <logdepthbuf_vertex>
	#include <clipping_planes_vertex>
	vViewPosition = - mvPosition.xyz;
	#include <worldpos_vertex>
	#include <envmap_vertex>
	#include <shadowmap_vertex>
	#include <fog_vertex>
}`,Py=`#define PHONG
uniform vec3 diffuse;
uniform vec3 emissive;
uniform vec3 specular;
uniform float shininess;
uniform float opacity;
#include <common>
#include <dithering_pars_fragment>
#include <color_pars_fragment>
#include <uv_pars_fragment>
#include <map_pars_fragment>
#include <alphamap_pars_fragment>
#include <alphatest_pars_fragment>
#include <alphahash_pars_fragment>
#include <aomap_pars_fragment>
#include <lightmap_pars_fragment>
#include <emissivemap_pars_fragment>
#include <envmap_common_pars_fragment>
#include <envmap_pars_fragment>
#include <envmap_physical_pars_fragment>
#include <fog_pars_fragment>
#include <bsdfs>
#include <lights_pars_begin>
#include <normal_pars_fragment>
#include <lights_phong_pars_fragment>
#include <shadowmap_pars_fragment>
#include <bumpmap_pars_fragment>
#include <normalmap_pars_fragment>
#include <specularmap_pars_fragment>
#include <logdepthbuf_pars_fragment>
#include <clipping_planes_pars_fragment>
void main() {
	vec4 diffuseColor = vec4( diffuse, opacity );
	#include <clipping_planes_fragment>
	ReflectedLight reflectedLight = ReflectedLight( vec3( 0.0 ), vec3( 0.0 ), vec3( 0.0 ), vec3( 0.0 ) );
	vec3 totalEmissiveRadiance = emissive;
	#include <logdepthbuf_fragment>
	#include <map_fragment>
	#include <color_fragment>
	#include <alphamap_fragment>
	#include <alphatest_fragment>
	#include <alphahash_fragment>
	#include <specularmap_fragment>
	#include <normal_fragment_begin>
	#include <normal_fragment_maps>
	#include <emissivemap_fragment>
	#include <lights_phong_fragment>
	#include <lights_fragment_begin>
	#include <lights_fragment_maps>
	#include <lights_fragment_end>
	#include <aomap_fragment>
	vec3 outgoingLight = reflectedLight.directDiffuse + reflectedLight.indirectDiffuse + reflectedLight.directSpecular + reflectedLight.indirectSpecular + totalEmissiveRadiance;
	#include <envmap_fragment>
	#include <opaque_fragment>
	#include <tonemapping_fragment>
	#include <colorspace_fragment>
	#include <fog_fragment>
	#include <premultiplied_alpha_fragment>
	#include <dithering_fragment>
}`,Iy=`#define STANDARD
varying vec3 vViewPosition;
#ifdef USE_TRANSMISSION
	varying vec3 vWorldPosition;
#endif
#include <common>
#include <batching_pars_vertex>
#include <uv_pars_vertex>
#include <displacementmap_pars_vertex>
#include <color_pars_vertex>
#include <fog_pars_vertex>
#include <normal_pars_vertex>
#include <morphtarget_pars_vertex>
#include <skinning_pars_vertex>
#include <shadowmap_pars_vertex>
#include <logdepthbuf_pars_vertex>
#include <clipping_planes_pars_vertex>
void main() {
	#include <uv_vertex>
	#include <color_vertex>
	#include <morphinstance_vertex>
	#include <morphcolor_vertex>
	#include <batching_vertex>
	#include <beginnormal_vertex>
	#include <morphnormal_vertex>
	#include <skinbase_vertex>
	#include <skinnormal_vertex>
	#include <defaultnormal_vertex>
	#include <normal_vertex>
	#include <begin_vertex>
	#include <morphtarget_vertex>
	#include <skinning_vertex>
	#include <displacementmap_vertex>
	#include <project_vertex>
	#include <logdepthbuf_vertex>
	#include <clipping_planes_vertex>
	vViewPosition = - mvPosition.xyz;
	#include <worldpos_vertex>
	#include <shadowmap_vertex>
	#include <fog_vertex>
#ifdef USE_TRANSMISSION
	vWorldPosition = worldPosition.xyz;
#endif
}`,Ly=`#define STANDARD
#ifdef PHYSICAL
	#define IOR
	#define USE_SPECULAR
#endif
uniform vec3 diffuse;
uniform vec3 emissive;
uniform float roughness;
uniform float metalness;
uniform float opacity;
#ifdef IOR
	uniform float ior;
#endif
#ifdef USE_SPECULAR
	uniform float specularIntensity;
	uniform vec3 specularColor;
	#ifdef USE_SPECULAR_COLORMAP
		uniform sampler2D specularColorMap;
	#endif
	#ifdef USE_SPECULAR_INTENSITYMAP
		uniform sampler2D specularIntensityMap;
	#endif
#endif
#ifdef USE_CLEARCOAT
	uniform float clearcoat;
	uniform float clearcoatRoughness;
#endif
#ifdef USE_DIFFUSE_ROUGHNESS
	uniform float diffuseRoughness;
	#ifdef USE_DIFFUSE_ROUGHNESSMAP
		uniform sampler2D diffuseRoughnessMap;
	#endif
#endif
#ifdef USE_DISPERSION
	uniform float dispersion;
#endif
#ifdef USE_RETROREFLECTION
	uniform float retroreflectivity;
#endif
#ifdef USE_IRIDESCENCE
	uniform float iridescence;
	uniform float iridescenceIOR;
	uniform float iridescenceThicknessMinimum;
	uniform float iridescenceThicknessMaximum;
#endif
#ifdef USE_SHEEN
	uniform vec3 sheenColor;
	uniform float sheenRoughness;
	#ifdef USE_SHEEN_COLORMAP
		uniform sampler2D sheenColorMap;
	#endif
	#ifdef USE_SHEEN_ROUGHNESSMAP
		uniform sampler2D sheenRoughnessMap;
	#endif
#endif
#ifdef USE_ANISOTROPY
	uniform vec2 anisotropyVector;
	#ifdef USE_ANISOTROPYMAP
		uniform sampler2D anisotropyMap;
	#endif
#endif
varying vec3 vViewPosition;
#include <common>
#include <dithering_pars_fragment>
#include <color_pars_fragment>
#include <uv_pars_fragment>
#include <map_pars_fragment>
#include <alphamap_pars_fragment>
#include <alphatest_pars_fragment>
#include <alphahash_pars_fragment>
#include <aomap_pars_fragment>
#include <lightmap_pars_fragment>
#include <emissivemap_pars_fragment>
#include <iridescence_fragment>
#include <envmap_common_pars_fragment>
#include <envmap_physical_pars_fragment>
#include <fog_pars_fragment>
#include <lights_pars_begin>
#include <normal_pars_fragment>
#include <lights_physical_pars_fragment>
#include <transmission_pars_fragment>
#include <shadowmap_pars_fragment>
#include <bumpmap_pars_fragment>
#include <normalmap_pars_fragment>
#include <clearcoat_pars_fragment>
#include <iridescence_pars_fragment>
#include <roughnessmap_pars_fragment>
#include <metalnessmap_pars_fragment>
#include <logdepthbuf_pars_fragment>
#include <clipping_planes_pars_fragment>
void main() {
	vec4 diffuseColor = vec4( diffuse, opacity );
	#include <clipping_planes_fragment>
	ReflectedLight reflectedLight = ReflectedLight( vec3( 0.0 ), vec3( 0.0 ), vec3( 0.0 ), vec3( 0.0 ) );
	vec3 totalEmissiveRadiance = emissive;
	#include <logdepthbuf_fragment>
	#include <map_fragment>
	#include <color_fragment>
	#include <alphamap_fragment>
	#include <alphatest_fragment>
	#include <alphahash_fragment>
	#include <roughnessmap_fragment>
	#include <metalnessmap_fragment>
	#include <normal_fragment_begin>
	#include <normal_fragment_maps>
	#include <clearcoat_normal_fragment_begin>
	#include <clearcoat_normal_fragment_maps>
	#include <emissivemap_fragment>
	#include <lights_physical_fragment>
	#include <lights_fragment_begin>
	#include <lights_fragment_maps>
	#include <lights_fragment_end>
	#include <aomap_fragment>
	vec3 totalDiffuse = reflectedLight.directDiffuse + reflectedLight.indirectDiffuse;
	vec3 totalSpecular = reflectedLight.directSpecular + reflectedLight.indirectSpecular;
	#include <transmission_fragment>
	vec3 outgoingLight = totalDiffuse + totalSpecular + totalEmissiveRadiance;
	#ifdef USE_SHEEN
 
		outgoingLight = outgoingLight + sheenSpecularDirect + sheenSpecularIndirect;
 
 	#endif
	#ifdef USE_CLEARCOAT
		float dotNVcc = saturate( dot( geometryClearcoatNormal, geometryViewDir ) );
		vec3 Fcc = F_Schlick( material.clearcoatF0, material.clearcoatF90, dotNVcc );
		outgoingLight = outgoingLight * ( 1.0 - material.clearcoat * Fcc ) + ( clearcoatSpecularDirect + clearcoatSpecularIndirect ) * material.clearcoat;
	#endif
	#include <opaque_fragment>
	#include <tonemapping_fragment>
	#include <colorspace_fragment>
	#include <fog_fragment>
	#include <premultiplied_alpha_fragment>
	#include <dithering_fragment>
}`,Dy=`#define TOON
varying vec3 vViewPosition;
#include <common>
#include <batching_pars_vertex>
#include <uv_pars_vertex>
#include <displacementmap_pars_vertex>
#include <color_pars_vertex>
#include <fog_pars_vertex>
#include <normal_pars_vertex>
#include <morphtarget_pars_vertex>
#include <skinning_pars_vertex>
#include <shadowmap_pars_vertex>
#include <logdepthbuf_pars_vertex>
#include <clipping_planes_pars_vertex>
void main() {
	#include <uv_vertex>
	#include <color_vertex>
	#include <morphinstance_vertex>
	#include <morphcolor_vertex>
	#include <batching_vertex>
	#include <beginnormal_vertex>
	#include <morphnormal_vertex>
	#include <skinbase_vertex>
	#include <skinnormal_vertex>
	#include <defaultnormal_vertex>
	#include <normal_vertex>
	#include <begin_vertex>
	#include <morphtarget_vertex>
	#include <skinning_vertex>
	#include <displacementmap_vertex>
	#include <project_vertex>
	#include <logdepthbuf_vertex>
	#include <clipping_planes_vertex>
	vViewPosition = - mvPosition.xyz;
	#include <worldpos_vertex>
	#include <shadowmap_vertex>
	#include <fog_vertex>
}`,Ny=`#define TOON
uniform vec3 diffuse;
uniform vec3 emissive;
uniform float opacity;
#include <common>
#include <dithering_pars_fragment>
#include <color_pars_fragment>
#include <uv_pars_fragment>
#include <map_pars_fragment>
#include <alphamap_pars_fragment>
#include <alphatest_pars_fragment>
#include <alphahash_pars_fragment>
#include <aomap_pars_fragment>
#include <lightmap_pars_fragment>
#include <emissivemap_pars_fragment>
#include <gradientmap_pars_fragment>
#include <fog_pars_fragment>
#include <bsdfs>
#include <lights_pars_begin>
#include <normal_pars_fragment>
#include <lights_toon_pars_fragment>
#include <shadowmap_pars_fragment>
#include <bumpmap_pars_fragment>
#include <normalmap_pars_fragment>
#include <logdepthbuf_pars_fragment>
#include <clipping_planes_pars_fragment>
void main() {
	vec4 diffuseColor = vec4( diffuse, opacity );
	#include <clipping_planes_fragment>
	ReflectedLight reflectedLight = ReflectedLight( vec3( 0.0 ), vec3( 0.0 ), vec3( 0.0 ), vec3( 0.0 ) );
	vec3 totalEmissiveRadiance = emissive;
	#include <logdepthbuf_fragment>
	#include <map_fragment>
	#include <color_fragment>
	#include <alphamap_fragment>
	#include <alphatest_fragment>
	#include <alphahash_fragment>
	#include <normal_fragment_begin>
	#include <normal_fragment_maps>
	#include <emissivemap_fragment>
	#include <lights_toon_fragment>
	#include <lights_fragment_begin>
	#include <lights_fragment_maps>
	#include <lights_fragment_end>
	#include <aomap_fragment>
	vec3 outgoingLight = reflectedLight.directDiffuse + reflectedLight.indirectDiffuse + totalEmissiveRadiance;
	#include <opaque_fragment>
	#include <tonemapping_fragment>
	#include <colorspace_fragment>
	#include <fog_fragment>
	#include <premultiplied_alpha_fragment>
	#include <dithering_fragment>
}`,Fy=`uniform float size;
uniform float scale;
#include <common>
#include <color_pars_vertex>
#include <fog_pars_vertex>
#include <morphtarget_pars_vertex>
#include <logdepthbuf_pars_vertex>
#include <clipping_planes_pars_vertex>
#ifdef USE_POINTS_UV
	varying vec2 vUv;
	uniform mat3 uvTransform;
#endif
void main() {
	#ifdef USE_POINTS_UV
		vUv = ( uvTransform * vec3( uv, 1 ) ).xy;
	#endif
	#include <color_vertex>
	#include <morphinstance_vertex>
	#include <morphcolor_vertex>
	#include <begin_vertex>
	#include <morphtarget_vertex>
	#include <project_vertex>
	gl_PointSize = size;
	#ifdef USE_SIZEATTENUATION
		bool isPerspective = isPerspectiveMatrix( projectionMatrix );
		if ( isPerspective ) gl_PointSize *= ( scale / - mvPosition.z );
	#endif
	#include <logdepthbuf_vertex>
	#include <clipping_planes_vertex>
	#include <worldpos_vertex>
	#include <fog_vertex>
}`,Uy=`uniform vec3 diffuse;
uniform float opacity;
#include <common>
#include <color_pars_fragment>
#include <map_particle_pars_fragment>
#include <alphatest_pars_fragment>
#include <alphahash_pars_fragment>
#include <fog_pars_fragment>
#include <logdepthbuf_pars_fragment>
#include <clipping_planes_pars_fragment>
void main() {
	vec4 diffuseColor = vec4( diffuse, opacity );
	#include <clipping_planes_fragment>
	vec3 outgoingLight = vec3( 0.0 );
	#include <logdepthbuf_fragment>
	#include <map_particle_fragment>
	#include <color_fragment>
	#include <alphatest_fragment>
	#include <alphahash_fragment>
	outgoingLight = diffuseColor.rgb;
	#include <opaque_fragment>
	#include <tonemapping_fragment>
	#include <colorspace_fragment>
	#include <fog_fragment>
	#include <premultiplied_alpha_fragment>
}`,Oy=`#include <common>
#include <batching_pars_vertex>
#include <fog_pars_vertex>
#include <morphtarget_pars_vertex>
#include <skinning_pars_vertex>
#include <logdepthbuf_pars_vertex>
#include <shadowmap_pars_vertex>
void main() {
	#include <batching_vertex>
	#include <beginnormal_vertex>
	#include <morphinstance_vertex>
	#include <morphnormal_vertex>
	#include <skinbase_vertex>
	#include <skinnormal_vertex>
	#include <defaultnormal_vertex>
	#include <begin_vertex>
	#include <morphtarget_vertex>
	#include <skinning_vertex>
	#include <project_vertex>
	#include <logdepthbuf_vertex>
	#include <worldpos_vertex>
	#include <shadowmap_vertex>
	#include <fog_vertex>
}`,By=`uniform vec3 color;
uniform float opacity;
#include <common>
#include <fog_pars_fragment>
#include <bsdfs>
#include <lights_pars_begin>
#include <logdepthbuf_pars_fragment>
#include <shadowmap_pars_fragment>
#include <shadowmask_pars_fragment>
void main() {
	#include <logdepthbuf_fragment>
	gl_FragColor = vec4( color, opacity * ( 1.0 - getShadowMask() ) );
	#include <tonemapping_fragment>
	#include <colorspace_fragment>
	#include <fog_fragment>
	#include <premultiplied_alpha_fragment>
}`,ky=`uniform float rotation;
uniform vec2 center;
#include <common>
#include <uv_pars_vertex>
#include <fog_pars_vertex>
#include <logdepthbuf_pars_vertex>
#include <clipping_planes_pars_vertex>
void main() {
	#include <uv_vertex>
	vec4 mvPosition = modelViewMatrix[ 3 ];
	vec2 scale = vec2( length( modelMatrix[ 0 ].xyz ), length( modelMatrix[ 1 ].xyz ) );
	#ifndef USE_SIZEATTENUATION
		bool isPerspective = isPerspectiveMatrix( projectionMatrix );
		if ( isPerspective ) scale *= - mvPosition.z;
	#endif
	vec2 alignedPosition = ( position.xy - ( center - vec2( 0.5 ) ) ) * scale;
	vec2 rotatedPosition;
	rotatedPosition.x = cos( rotation ) * alignedPosition.x - sin( rotation ) * alignedPosition.y;
	rotatedPosition.y = sin( rotation ) * alignedPosition.x + cos( rotation ) * alignedPosition.y;
	mvPosition.xy += rotatedPosition;
	gl_Position = projectionMatrix * mvPosition;
	#include <logdepthbuf_vertex>
	#include <clipping_planes_vertex>
	#include <fog_vertex>
}`,zy=`uniform vec3 diffuse;
uniform float opacity;
#include <common>
#include <uv_pars_fragment>
#include <map_pars_fragment>
#include <alphamap_pars_fragment>
#include <alphatest_pars_fragment>
#include <alphahash_pars_fragment>
#include <fog_pars_fragment>
#include <logdepthbuf_pars_fragment>
#include <clipping_planes_pars_fragment>
void main() {
	vec4 diffuseColor = vec4( diffuse, opacity );
	#include <clipping_planes_fragment>
	vec3 outgoingLight = vec3( 0.0 );
	#include <logdepthbuf_fragment>
	#include <map_fragment>
	#include <alphamap_fragment>
	#include <alphatest_fragment>
	#include <alphahash_fragment>
	outgoingLight = diffuseColor.rgb;
	#include <opaque_fragment>
	#include <tonemapping_fragment>
	#include <colorspace_fragment>
	#include <fog_fragment>
}`,qt={alphahash_fragment:cx,alphahash_pars_fragment:lx,alphamap_fragment:hx,alphamap_pars_fragment:ux,alphatest_fragment:dx,alphatest_pars_fragment:fx,aomap_fragment:px,aomap_pars_fragment:mx,batching_pars_vertex:gx,batching_vertex:xx,begin_vertex:_x,beginnormal_vertex:yx,bsdfs:vx,iridescence_fragment:Mx,bumpmap_pars_fragment:bx,clipping_planes_fragment:Sx,clipping_planes_pars_fragment:Tx,clipping_planes_pars_vertex:wx,clipping_planes_vertex:Ex,color_fragment:Ax,color_pars_fragment:Rx,color_pars_vertex:Cx,color_vertex:Px,common:Ix,defaultnormal_vertex:Lx,displacementmap_pars_vertex:Dx,displacementmap_vertex:Nx,emissivemap_fragment:Fx,emissivemap_pars_fragment:Ux,colorspace_fragment:Ox,colorspace_pars_fragment:Bx,envmap_fragment:kx,envmap_common_pars_fragment:zx,envmap_pars_fragment:Hx,envmap_pars_vertex:Gx,envmap_physical_pars_fragment:Qx,envmap_vertex:Vx,fog_vertex:Wx,fog_pars_vertex:Xx,fog_fragment:qx,fog_pars_fragment:Yx,gradientmap_pars_fragment:Kx,lightmap_pars_fragment:Zx,lights_lambert_fragment:$x,lights_lambert_pars_fragment:Jx,lights_pars_begin:jx,lights_toon_fragment:t_,lights_toon_pars_fragment:e_,lights_phong_fragment:n_,lights_phong_pars_fragment:i_,lights_physical_fragment:s_,lights_physical_pars_fragment:r_,lights_fragment_begin:o_,lights_fragment_maps:a_,lights_fragment_end:c_,lightprobes_pars_fragment:l_,logdepthbuf_fragment:h_,logdepthbuf_pars_fragment:u_,logdepthbuf_pars_vertex:d_,logdepthbuf_vertex:f_,map_fragment:p_,map_pars_fragment:m_,map_particle_fragment:g_,map_particle_pars_fragment:x_,metalnessmap_fragment:__,metalnessmap_pars_fragment:y_,morphinstance_vertex:v_,morphcolor_vertex:M_,morphnormal_vertex:b_,morphtarget_pars_vertex:S_,morphtarget_vertex:T_,normal_fragment_begin:w_,normal_fragment_maps:E_,normal_pars_fragment:A_,normal_pars_vertex:R_,normal_vertex:C_,normalmap_pars_fragment:P_,clearcoat_normal_fragment_begin:I_,clearcoat_normal_fragment_maps:L_,clearcoat_pars_fragment:D_,iridescence_pars_fragment:N_,opaque_fragment:F_,packing:U_,premultiplied_alpha_fragment:O_,project_vertex:B_,dithering_fragment:k_,dithering_pars_fragment:z_,roughnessmap_fragment:H_,roughnessmap_pars_fragment:G_,shadowmap_pars_fragment:V_,shadowmap_pars_vertex:W_,shadowmap_vertex:X_,shadowmask_pars_fragment:q_,skinbase_vertex:Y_,skinning_pars_vertex:K_,skinning_vertex:Z_,skinnormal_vertex:$_,specularmap_fragment:J_,specularmap_pars_fragment:j_,tonemapping_fragment:Q_,tonemapping_pars_fragment:ty,transmission_fragment:ey,transmission_pars_fragment:ny,uv_pars_fragment:iy,uv_pars_vertex:sy,uv_vertex:ry,worldpos_vertex:oy,background_vert:ay,background_frag:cy,backgroundCube_vert:ly,backgroundCube_frag:hy,cube_vert:uy,cube_frag:dy,depth_vert:fy,depth_frag:py,distance_vert:my,distance_frag:gy,equirect_vert:xy,equirect_frag:_y,linedashed_vert:yy,linedashed_frag:vy,meshbasic_vert:My,meshbasic_frag:by,meshlambert_vert:Sy,meshlambert_frag:Ty,meshmatcap_vert:wy,meshmatcap_frag:Ey,meshnormal_vert:Ay,meshnormal_frag:Ry,meshphong_vert:Cy,meshphong_frag:Py,meshphysical_vert:Iy,meshphysical_frag:Ly,meshtoon_vert:Dy,meshtoon_frag:Ny,points_vert:Fy,points_frag:Uy,shadow_vert:Oy,shadow_frag:By,sprite_vert:ky,sprite_frag:zy},vt={common:{diffuse:{value:new Ft(16777215)},opacity:{value:1},map:{value:null},mapTransform:{value:new kt},alphaMap:{value:null},alphaMapTransform:{value:new kt},alphaTest:{value:0}},specularmap:{specularMap:{value:null},specularMapTransform:{value:new kt}},envmap:{envMap:{value:null},envMapRotation:{value:new kt},reflectivity:{value:1},ior:{value:1.5},refractionRatio:{value:.98},dfgLUT:{value:null}},aomap:{aoMap:{value:null},aoMapIntensity:{value:1},aoMapTransform:{value:new kt}},lightmap:{lightMap:{value:null},lightMapIntensity:{value:1},lightMapTransform:{value:new kt}},bumpmap:{bumpMap:{value:null},bumpMapTransform:{value:new kt},bumpScale:{value:1}},normalmap:{normalMap:{value:null},normalMapTransform:{value:new kt},normalScale:{value:new Kt(1,1)}},displacementmap:{displacementMap:{value:null},displacementMapTransform:{value:new kt},displacementScale:{value:1},displacementBias:{value:0}},emissivemap:{emissiveMap:{value:null},emissiveMapTransform:{value:new kt}},metalnessmap:{metalnessMap:{value:null},metalnessMapTransform:{value:new kt}},roughnessmap:{roughnessMap:{value:null},roughnessMapTransform:{value:new kt}},gradientmap:{gradientMap:{value:null}},fog:{fogDensity:{value:25e-5},fogNear:{value:1},fogFar:{value:2e3},fogColor:{value:new Ft(16777215)}},lights:{ambientLightColor:{value:[]},lightProbe:{value:[]},sunLights:{value:[],properties:{direction:{},color:{}}},sunLightShadows:{value:[],properties:{shadowIntensity:1,shadowBias:{},shadowNormalBias:{},shadowRadius:{},shadowMapSize:{}}},sunShadowMatrix:{value:[]},sunShadowCascade:{value:[]},directionalLights:{value:[],properties:{direction:{},color:{}}},directionalLightShadows:{value:[],properties:{shadowIntensity:1,shadowBias:{},shadowNormalBias:{},shadowRadius:{},shadowMapSize:{}}},directionalShadowMatrix:{value:[]},spotLights:{value:[],properties:{color:{},position:{},direction:{},distance:{},coneCos:{},penumbraCos:{},decay:{}}},spotLightShadows:{value:[],properties:{shadowIntensity:1,shadowBias:{},shadowNormalBias:{},shadowRadius:{},shadowMapSize:{}}},spotLightMap:{value:[]},spotLightMatrix:{value:[]},pointLights:{value:[],properties:{color:{},position:{},decay:{},distance:{}}},pointLightShadows:{value:[],properties:{shadowIntensity:1,shadowBias:{},shadowNormalBias:{},shadowRadius:{},shadowMapSize:{},shadowCameraNear:{},shadowCameraFar:{}}},pointShadowMatrix:{value:[]},hemisphereLights:{value:[],properties:{direction:{},skyColor:{},groundColor:{}}},rectAreaLights:{value:[],properties:{color:{},position:{},width:{},height:{}}},ltc_1:{value:null},ltc_2:{value:null},probesSH:{value:[]},probesMin:{value:[]},probesMax:{value:[]},probesResolution:{value:[]}},points:{diffuse:{value:new Ft(16777215)},opacity:{value:1},size:{value:1},scale:{value:1},map:{value:null},alphaMap:{value:null},alphaMapTransform:{value:new kt},alphaTest:{value:0},uvTransform:{value:new kt}},sprite:{diffuse:{value:new Ft(16777215)},opacity:{value:1},center:{value:new Kt(.5,.5)},rotation:{value:0},map:{value:null},mapTransform:{value:new kt},alphaMap:{value:null},alphaMapTransform:{value:new kt},alphaTest:{value:0}}},Mi={basic:{uniforms:an([vt.common,vt.specularmap,vt.envmap,vt.aomap,vt.lightmap,vt.fog]),vertexShader:qt.meshbasic_vert,fragmentShader:qt.meshbasic_frag},lambert:{uniforms:an([vt.common,vt.specularmap,vt.envmap,vt.aomap,vt.lightmap,vt.emissivemap,vt.bumpmap,vt.normalmap,vt.displacementmap,vt.fog,vt.lights,{emissive:{value:new Ft(0)},envMapIntensity:{value:1}}]),vertexShader:qt.meshlambert_vert,fragmentShader:qt.meshlambert_frag},phong:{uniforms:an([vt.common,vt.specularmap,vt.envmap,vt.aomap,vt.lightmap,vt.emissivemap,vt.bumpmap,vt.normalmap,vt.displacementmap,vt.fog,vt.lights,{emissive:{value:new Ft(0)},specular:{value:new Ft(1118481)},shininess:{value:30},envMapIntensity:{value:1}}]),vertexShader:qt.meshphong_vert,fragmentShader:qt.meshphong_frag},standard:{uniforms:an([vt.common,vt.envmap,vt.aomap,vt.lightmap,vt.emissivemap,vt.bumpmap,vt.normalmap,vt.displacementmap,vt.roughnessmap,vt.metalnessmap,vt.fog,vt.lights,{emissive:{value:new Ft(0)},roughness:{value:1},metalness:{value:0},envMapIntensity:{value:1}}]),vertexShader:qt.meshphysical_vert,fragmentShader:qt.meshphysical_frag},toon:{uniforms:an([vt.common,vt.aomap,vt.lightmap,vt.emissivemap,vt.bumpmap,vt.normalmap,vt.displacementmap,vt.gradientmap,vt.fog,vt.lights,{emissive:{value:new Ft(0)}}]),vertexShader:qt.meshtoon_vert,fragmentShader:qt.meshtoon_frag},matcap:{uniforms:an([vt.common,vt.bumpmap,vt.normalmap,vt.displacementmap,vt.fog,{matcap:{value:null}}]),vertexShader:qt.meshmatcap_vert,fragmentShader:qt.meshmatcap_frag},points:{uniforms:an([vt.points,vt.fog]),vertexShader:qt.points_vert,fragmentShader:qt.points_frag},dashed:{uniforms:an([vt.common,vt.fog,{scale:{value:1},dashSize:{value:1},totalSize:{value:2}}]),vertexShader:qt.linedashed_vert,fragmentShader:qt.linedashed_frag},depth:{uniforms:an([vt.common,vt.displacementmap]),vertexShader:qt.depth_vert,fragmentShader:qt.depth_frag},normal:{uniforms:an([vt.common,vt.bumpmap,vt.normalmap,vt.displacementmap,{opacity:{value:1}}]),vertexShader:qt.meshnormal_vert,fragmentShader:qt.meshnormal_frag},sprite:{uniforms:an([vt.sprite,vt.fog]),vertexShader:qt.sprite_vert,fragmentShader:qt.sprite_frag},background:{uniforms:{uvTransform:{value:new kt},t2D:{value:null},backgroundIntensity:{value:1}},vertexShader:qt.background_vert,fragmentShader:qt.background_frag},backgroundCube:{uniforms:{envMap:{value:null},backgroundBlurriness:{value:0},backgroundIntensity:{value:1},backgroundRotation:{value:new kt}},vertexShader:qt.backgroundCube_vert,fragmentShader:qt.backgroundCube_frag},cube:{uniforms:{tCube:{value:null},tFlip:{value:-1},opacity:{value:1}},vertexShader:qt.cube_vert,fragmentShader:qt.cube_frag},equirect:{uniforms:{tEquirect:{value:null}},vertexShader:qt.equirect_vert,fragmentShader:qt.equirect_frag},distance:{uniforms:an([vt.common,vt.displacementmap,{referencePosition:{value:new H},nearDistance:{value:1},farDistance:{value:1e3}}]),vertexShader:qt.distance_vert,fragmentShader:qt.distance_frag},shadow:{uniforms:an([vt.lights,vt.fog,{color:{value:new Ft(0)},opacity:{value:1}}]),vertexShader:qt.shadow_vert,fragmentShader:qt.shadow_frag}};Mi.physical={uniforms:an([Mi.standard.uniforms,{clearcoat:{value:0},clearcoatMap:{value:null},clearcoatMapTransform:{value:new kt},clearcoatNormalMap:{value:null},clearcoatNormalMapTransform:{value:new kt},clearcoatNormalScale:{value:new Kt(1,1)},clearcoatRoughness:{value:0},clearcoatRoughnessMap:{value:null},clearcoatRoughnessMapTransform:{value:new kt},diffuseRoughness:{value:0},diffuseRoughnessMap:{value:null},diffuseRoughnessMapTransform:{value:new kt},dispersion:{value:0},retroreflectivity:{value:0},iridescence:{value:0},iridescenceMap:{value:null},iridescenceMapTransform:{value:new kt},iridescenceIOR:{value:1.3},iridescenceThicknessMinimum:{value:100},iridescenceThicknessMaximum:{value:400},iridescenceThicknessMap:{value:null},iridescenceThicknessMapTransform:{value:new kt},sheen:{value:0},sheenColor:{value:new Ft(0)},sheenColorMap:{value:null},sheenColorMapTransform:{value:new kt},sheenRoughness:{value:1},sheenRoughnessMap:{value:null},sheenRoughnessMapTransform:{value:new kt},transmission:{value:0},transmissionMap:{value:null},transmissionMapTransform:{value:new kt},transmissionSamplerSize:{value:new Kt},transmissionSamplerMap:{value:null},thickness:{value:0},thicknessMap:{value:null},thicknessMapTransform:{value:new kt},attenuationDistance:{value:0},attenuationColor:{value:new Ft(0)},specularColor:{value:new Ft(1,1,1)},specularColorMap:{value:null},specularColorMapTransform:{value:new kt},specularIntensity:{value:1},specularIntensityMap:{value:null},specularIntensityMapTransform:{value:new kt},anisotropyVector:{value:new Kt},anisotropyMap:{value:null},anisotropyMapTransform:{value:new kt}}]),vertexShader:qt.meshphysical_vert,fragmentShader:qt.meshphysical_frag};gl={r:0,b:0,g:0},Hy=new Bt,am=new kt;am.set(-1,0,0,0,1,0,0,0,1);Jo=class extends On{constructor(t=1,e={}){super(t,t,e),this.isWebGLCubeRenderTarget=!0;let n={width:t,height:t,depth:1},s=[n,n,n,n,n,n];this.texture=new Ao(s),this._setTextureOptions(e),this.texture.isRenderTargetTexture=!0}fromEquirectangularTexture(t,e){this.texture.type=e.type,this.texture.colorSpace=e.colorSpace,this.texture.generateMipmaps=e.generateMipmaps,this.texture.minFilter=e.minFilter,this.texture.magFilter=e.magFilter;let n={uniforms:{tEquirect:{value:null}},vertexShader:`

				varying vec3 vWorldDirection;

				vec3 transformDirection( in vec3 dir, in mat4 matrix ) {

					return normalize( ( matrix * vec4( dir, 0.0 ) ).xyz );

				}

				void main() {

					vWorldDirection = transformDirection( position, modelMatrix );

					#include <begin_vertex>
					#include <project_vertex>

				}
			`,fragmentShader:`

				uniform sampler2D tEquirect;

				varying vec3 vWorldDirection;

				#include <common>

				void main() {

					vec3 direction = normalize( vWorldDirection );

					vec2 sampleUV = equirectUv( direction );

					gl_FragColor = texture2D( tEquirect, sampleUV );

				}
			`},s=new Rr(5,5,5),r=new mi({name:"CubemapFromEquirect",uniforms:zs(n.uniforms),vertexShader:n.vertexShader,fragmentShader:n.fragmentShader,side:vn,blending:Fs});r.uniforms.tEquirect.value=e;let o=new _n(s,r),a=e.minFilter;return e.minFilter===$n&&(e.minFilter=ke),new Ir(1,10,this).update(t,o),e.minFilter=a,o.geometry.dispose(),o.material.dispose(),this}clear(t,e=!0,n=!0,s=!0){let r=t.getRenderTarget();for(let o=0;o<6;o++)t.setRenderTarget(this,o),t.clear(e,n,s);t.setRenderTarget(r)}},kp=256,Yy=3,Ky=20,cm=256,lm=16,Zy=3,$y=new H,Jy=new Ft,zr=class i{constructor(t){this._renderer=t,this._cubeSize=0,this._sourceTarget=null,this._cubeCamera=new Ir(1,10,null),this._boxMesh=new _n(new Rr(5,5,5),null),this._cubemapMaterial=null,this._equirectMaterial=null,this._blurMaterial=null,this._ggxMaterial=null,this._integrationMaterial=null}fromScene(t,e=0,n=.1,s=100,r={}){let{size:o=256,position:a=$y}=r,c=this._renderer;this._setSize(o);let l=this._allocateTarget(),h=this._getSourceTarget(!0);e>0&&(h.texture.mipmapsAutoUpdate=!1);let d=c.autoClear,u=c.autoClearColor,f=c.autoClearDepth,m=c.autoClearStencil,y=t.background;c.autoClear=!0,c.autoClearColor=!0,c.autoClearDepth=!0,c.autoClearStencil=!0,y===null&&(t.background=c.getClearColor(Jy));let p=new Ir(n,s,h);return p.position.copy(a),p.update(c,t),c.autoClear=d,c.autoClearColor=u,c.autoClearDepth=f,c.autoClearStencil=m,t.background=y,e>0&&(h.texture.mipmapsAutoUpdate=!0,this._blur(l,e)),this._applyPMREM(l),l}fromEquirectangular(t,e=null){return this._fromTexture(t,e)}fromCubemap(t,e=null){return this._fromTexture(t,e)}compileCubemapShader(){this._cubemapMaterial===null&&(this._cubemapMaterial=Gp(),this._compileMaterial(this._cubemapMaterial))}compileEquirectangularShader(){this._equirectMaterial===null&&(this._equirectMaterial=Hp(),this._compileMaterial(this._equirectMaterial))}dispose(){this._sourceTarget!==null&&this._sourceTarget.dispose(),this._cubemapMaterial!==null&&this._cubemapMaterial.dispose(),this._equirectMaterial!==null&&this._equirectMaterial.dispose(),this._blurMaterial!==null&&this._blurMaterial.dispose(),this._ggxMaterial!==null&&this._ggxMaterial.dispose(),this._integrationMaterial!==null&&this._integrationMaterial.dispose(),this._boxMesh.geometry.dispose()}static lodToRoughness(t,e){return e>0?1-Math.sqrt(1-t/e):0}_setSize(t){this._cubeSize=Math.max(kp,mu(t))}_fromTexture(t,e){t.mapping===Os||t.mapping===Nr?this._setSize(t.image.length===0?kp:t.image[0].width||t.image[0].image.width):this._setSize(t.image.width/4);let n=e||this._allocateTarget();return this._textureToCubemap(t),this._applyPMREM(n),n}_allocateTarget(){let t=this._cubeSize,e=zp(t,!1,!1),n=Math.log2(t)-Yy;for(let s=0;s<=n;s++)e.texture.mipmaps.push({width:t>>s,height:t>>s});return e.texture.name="PMREM",e.texture.isPMREMTexture=!0,e}_getSourceTarget(t=!1){let e=this._cubeSize,n=this._sourceTarget;return(n===null||n.width!==e||t&&n.depthBuffer===!1)&&(n!==null&&n.dispose(),this._sourceTarget=zp(e,!0,t)),this._sourceTarget}_compileMaterial(t){this._boxMesh.material=t,this._renderer.compile(this._boxMesh,this._cubeCamera.children[0])}_renderCube(t,e,n){let s=this._boxMesh,r=this._cubeCamera;s.material=n,r.renderTarget=t,r.activeMipmapLevel=e;let o=t.width>>e;t.viewport.set(0,0,o,o),r.update(this._renderer,s),t.viewport.set(0,0,t.width,t.height)}_textureToCubemap(t){let e;t.mapping===Os||t.mapping===Nr?(this._cubemapMaterial===null&&(this._cubemapMaterial=Gp()),e=this._cubemapMaterial,e.uniforms.flipEnvMap.value=t.isRenderTargetTexture===!1?-1:1):(this._equirectMaterial===null&&(this._equirectMaterial=Hp()),e=this._equirectMaterial),e.uniforms.envMap.value=t,this._renderCube(this._getSourceTarget(),0,e)}_applyPMREM(t){this._ggxMaterial===null&&(this._ggxMaterial=jy(),this._integrationMaterial=Qy());let e=this._cubeSize,n=t.texture.mipmaps.length-1,s=this._ggxMaterial.uniforms;s.envMap.value=this._sourceTarget.texture;let r=this._integrationMaterial.uniforms;r.envMap.value=this._sourceTarget.texture,r.sourceLod.value=Math.log2(e/lm);for(let o=0;o<=n;o++){let a=i.lodToRoughness(o,n);if(o>n-Zy)r.roughness.value=a,this._renderCube(t,o,this._integrationMaterial);else{let c=a>0?Math.log2(e)+.5*Math.log2(6/(cm*Math.pow(a,4)))+.5:0;s.roughness.value=a,s.lodBias.value=c,this._renderCube(t,o,this._ggxMaterial)}}}_blur(t,e){this._blurMaterial===null&&(this._blurMaterial=tv());let n=this._blurMaterial,s=n.uniforms,r=this._sourceTarget;s.sigma.value=Math.min(e,Math.PI)/Math.SQRT2,s.envMap.value=r.texture,this._renderCube(t,0,n),s.envMap.value=t.texture,this._renderCube(r,0,n)}};cv={[Zh]:"LINEAR_TONE_MAPPING",[$h]:"REINHARD_TONE_MAPPING",[Jh]:"CINEON_TONE_MAPPING",[Ho]:"ACES_FILMIC_TONE_MAPPING",[Qh]:"AGX_TONE_MAPPING",[tu]:"NEUTRAL_TONE_MAPPING",[jh]:"CUSTOM_TONE_MAPPING"};hm=new ze,um=new Ui(1,1),dm=new Co(1),fm=new go,pm=new dc,mm=new Ao,Vp=[],Wp=[],Xp=new Float32Array(16),qp=new Float32Array(9),Yp=new Float32Array(4);Pu=class{constructor(t,e,n){this.id=t,this.addr=n,this.cache=[],this.type=e.type,this.setValue=Cv(e.type)}},Iu=class{constructor(t,e,n){this.id=t,this.addr=n,this.cache=[],this.type=e.type,this.size=e.size,this.setValue=Zv(e.type)}},Lu=class{constructor(t){this.id=t,this.seq=[],this.map={}}setValue(t,e,n){let s=this.seq;for(let r=0,o=s.length;r!==o;++r){let a=s[r];a.setValue(t,e[a.id],n)}}},Ru=/(\w+)(\])?(\[|\.)?/g;kr=class{constructor(t,e){this.seq=[],this.map={};let n=t.getProgramParameter(e,t.ACTIVE_UNIFORMS);for(let o=0;o<n;++o){let a=t.getActiveUniform(e,o),c=t.getUniformLocation(e,a.name);$v(a,c,this)}let s=[],r=[];for(let o of this.seq)o.type===t.SAMPLER_2D_SHADOW||o.type===t.SAMPLER_CUBE_SHADOW||o.type===t.SAMPLER_2D_ARRAY_SHADOW?s.push(o):r.push(o);s.length>0&&(this.seq=s.concat(r))}setValue(t,e,n,s){let r=this.map[e];r!==void 0&&r.setValue(t,n,s)}setOptional(t,e,n){let s=e[n];s!==void 0&&this.setValue(t,n,s)}static upload(t,e,n,s){for(let r=0,o=e.length;r!==o;++r){let a=e[r],c=n[a.id];c.needsUpdate!==!1&&a.setValue(t,c.value,s)}}static seqWithValue(t,e){let n=[];for(let s=0,r=t.length;s!==r;++s){let o=t[s];o.id in e&&n.push(o)}return n}};Jv=37297,jv=0;$p=new kt;nM={[Zh]:"Linear",[$h]:"Reinhard",[Jh]:"Cineon",[Ho]:"ACESFilmic",[Qh]:"AgX",[tu]:"Neutral",[jh]:"Custom"};xl=new H;cM=/^[ \t]*#include +<([\w\d./]+)>/gm;hM=/#pragma unroll_loop_start\s+for\s*\(\s*int\s+i\s*=\s*(\d+)\s*;\s*i\s*<\s*(\d+)\s*;\s*i\s*\+\+\s*\)\s*{([\s\S]+?)}\s+#pragma unroll_loop_end/g;dM={[zo]:"SHADOWMAP_TYPE_PCF",[Lr]:"SHADOWMAP_TYPE_VSM"};pM={[Nr]:"ENVMAP_MODE_REFRACTION"};gM={[Kh]:"ENVMAP_BLENDING_MULTIPLY",[yp]:"ENVMAP_BLENDING_MIX",[vp]:"ENVMAP_BLENDING_ADD"};yM=0,Nu=class{constructor(){this.shaderCache=new Map,this.materialCache=new Map}update(t,e,n){let s=this._getShaderCacheForMaterial(t);return s.has(e)===!1&&(s.add(e),e.usedTimes++),s.has(n)===!1&&(s.add(n),n.usedTimes++),this}remove(t){let e=this.materialCache.get(t);for(let n of e)n.usedTimes--,n.usedTimes===0&&this.shaderCache.delete(n.code);return this.materialCache.delete(t),this}getVertexShaderStage(t){return this._getShaderStage(t.vertexShader)}getFragmentShaderStage(t){return this._getShaderStage(t.fragmentShader)}dispose(){this.shaderCache.clear(),this.materialCache.clear()}_getShaderCacheForMaterial(t){let e=this.materialCache,n=e.get(t);return n===void 0&&(n=new Set,e.set(t,n)),n}_getShaderStage(t){let e=this.shaderCache,n=e.get(t);return n===void 0&&(n=new Fu(t),e.set(t,n)),n}},Fu=class{constructor(t){this.id=yM++,this.code=t,this.usedTimes=0}};AM=0;IM=`void main() {
	gl_Position = vec4( position, 1.0 );
}`,LM=`uniform sampler2D shadow_pass;
uniform vec2 resolution;
uniform float radius;
void main() {
	const float samples = float( VSM_SAMPLES );
	float mean = 0.0;
	float squared_mean = 0.0;
	float uvStride = samples <= 1.0 ? 0.0 : 2.0 / ( samples - 1.0 );
	float uvStart = samples <= 1.0 ? 0.0 : - 1.0;
	for ( float i = 0.0; i < samples; i ++ ) {
		float uvOffset = uvStart + i * uvStride;
		#ifdef HORIZONTAL_PASS
			vec2 distribution = texture2D( shadow_pass, ( gl_FragCoord.xy + vec2( uvOffset, 0.0 ) * radius ) / resolution ).rg;
			mean += distribution.x;
			squared_mean += distribution.y * distribution.y + distribution.x * distribution.x;
		#else
			float depth = texture2D( shadow_pass, ( gl_FragCoord.xy + vec2( 0.0, uvOffset ) * radius ) / resolution ).r;
			mean += depth;
			squared_mean += depth * depth;
		#endif
	}
	mean = mean / samples;
	squared_mean = squared_mean / samples;
	float std_dev = sqrt( max( 0.0, squared_mean - mean * mean ) );
	gl_FragColor = vec4( mean, std_dev, 0.0, 1.0 );
}`,DM=[new H(1,0,0),new H(-1,0,0),new H(0,1,0),new H(0,-1,0),new H(0,0,1),new H(0,0,-1)],NM=[new H(0,-1,0),new H(0,-1,0),new H(0,0,1),new H(0,0,-1),new H(0,-1,0),new H(0,-1,0)],rm=new Bt,Zo=new H,Cu=new H;kM=`
void main() {

	gl_Position = vec4( position, 1.0 );

}`,zM=`
uniform sampler2DArray depthColor;
uniform float depthWidth;
uniform float depthHeight;

void main() {

	vec2 coord = vec2( gl_FragCoord.x / depthWidth, gl_FragCoord.y / depthHeight );

	if ( coord.x >= 1.0 ) {

		gl_FragDepth = texture( depthColor, vec3( coord.x - 1.0, coord.y, 1 ) ).r;

	} else {

		gl_FragDepth = texture( depthColor, vec3( coord.x, coord.y, 0 ) ).r;

	}

}`,Uu=class{constructor(){this.texture=null,this.mesh=null,this.depthNear=0,this.depthFar=0}init(t,e){if(this.texture===null){let n=new Po(t.texture);(t.depthNear!==e.depthNear||t.depthFar!==e.depthFar)&&(this.depthNear=t.depthNear,this.depthFar=t.depthFar),this.texture=n}}getMesh(t){if(this.texture!==null&&this.mesh===null){let e=t.cameras[0].viewport,n=new mi({vertexShader:kM,fragmentShader:zM,uniforms:{depthColor:{value:this.texture},depthWidth:{value:e.z},depthHeight:{value:e.w}}});this.mesh=new _n(new Io(20,20),n)}return this.mesh}reset(){this.texture=null,this.mesh=null}getDepthTexture(){return this.texture}},Ou=class extends fi{constructor(t,e){super();let n=this,s=null,r=1,o=null,a="local-floor",c=1,l=null,h=null,d=null,u=null,f=null,m=null,y=typeof XRWebGLBinding<"u",p=new Uu,g={},x=e.getContextAttributes(),M=null,v=null,E=[],w=[],_=new Kt,b=null,P=null,C=new Be;C.viewport=new le;let L=new Be;L.viewport=new le;let D=[C,L],I=new Ec,A=null,U=null;this.cameraAutoUpdate=!0,this.enabled=!1,this.isPresenting=!1,this.getController=function(Y){let Q=E[Y];return Q===void 0&&(Q=new Mr,E[Y]=Q),Q.getTargetRaySpace()},this.getControllerGrip=function(Y){let Q=E[Y];return Q===void 0&&(Q=new Mr,E[Y]=Q),Q.getGripSpace()},this.getHand=function(Y){let Q=E[Y];return Q===void 0&&(Q=new Mr,E[Y]=Q),Q.getHandSpace()};function O(Y){let Q=w.indexOf(Y.inputSource);if(Q===-1)return;let it=E[Q];it!==void 0&&(it.update(Y.inputSource,Y.frame,l||o),it.dispatchEvent({type:Y.type,data:Y.inputSource}))}function B(){s.removeEventListener("select",O),s.removeEventListener("selectstart",O),s.removeEventListener("selectend",O),s.removeEventListener("squeeze",O),s.removeEventListener("squeezestart",O),s.removeEventListener("squeezeend",O),s.removeEventListener("end",B),s.removeEventListener("inputsourceschange",$);for(let Y=0;Y<E.length;Y++){let Q=w[Y];Q!==null&&(w[Y]=null,E[Y].disconnect(Q))}A=null,U=null,p.reset();for(let Y in g)delete g[Y];if(t.setRenderTarget(M),f=null,u=null,d=null,s=null,v=null,Tt.stop(),n.isPresenting=!1,t.setPixelRatio(b),t.setSize(_.width,_.height,!1),P!==null){let Y=P.camera;Y.fov=P.fov,Y.zoom=P.zoom,Y.updateProjectionMatrix(),P=null}n.dispatchEvent({type:"sessionend"})}this.setFramebufferScaleFactor=function(Y){r=Y,n.isPresenting===!0&&Pt("WebXRManager: Cannot change framebuffer scale while presenting.")},this.setReferenceSpaceType=function(Y){a=Y,n.isPresenting===!0&&Pt("WebXRManager: Cannot change reference space type while presenting.")},this.getReferenceSpace=function(){return l||o},this.setReferenceSpace=function(Y){l=Y},this.getBaseLayer=function(){return u!==null?u:f},this.getBinding=function(){return d===null&&y&&(d=new XRWebGLBinding(s,e)),d},this.getFrame=function(){return m},this.getSession=function(){return s},this.setSession=async function(Y){if(s=Y,s!==null){if(M=t.getRenderTarget(),s.addEventListener("select",O),s.addEventListener("selectstart",O),s.addEventListener("selectend",O),s.addEventListener("squeeze",O),s.addEventListener("squeezestart",O),s.addEventListener("squeezeend",O),s.addEventListener("end",B),s.addEventListener("inputsourceschange",$),x.xrCompatible!==!0&&await e.makeXRCompatible(),b=t.getPixelRatio(),t.getSize(_),y&&"createProjectionLayer"in XRWebGLBinding.prototype){let it=null,gt=null,ot=null;x.depth&&(ot=x.stencil?e.DEPTH24_STENCIL8:e.DEPTH_COMPONENT24,it=x.stencil?Gi:Di,gt=x.stencil?ks:ai);let Lt={colorFormat:e.RGBA8,depthFormat:ot,scaleFactor:r};d=this.getBinding(),u=d.createProjectionLayer(Lt),s.updateRenderState({layers:[u]}),t.setPixelRatio(1),t.setSize(u.textureWidth,u.textureHeight,!1),v=new On(u.textureWidth,u.textureHeight,{format:Jn,type:Pn,depthTexture:new Ui(u.textureWidth,u.textureHeight,gt,void 0,void 0,void 0,void 0,void 0,void 0,it),stencilBuffer:x.stencil,colorSpace:t.outputColorSpace,samples:x.antialias?4:0,resolveDepthBuffer:u.ignoreDepthValues===!1,resolveStencilBuffer:u.ignoreDepthValues===!1,storeMultisampledDepthBuffer:u.ignoreDepthValues===!1,storeMultisampledStencilBuffer:u.ignoreDepthValues===!1})}else{let it={antialias:x.antialias,alpha:!0,depth:x.depth,stencil:x.stencil,framebufferScaleFactor:r};f=new XRWebGLLayer(s,e,it),s.updateRenderState({baseLayer:f}),t.setPixelRatio(1),t.setSize(f.framebufferWidth,f.framebufferHeight,!1),v=new On(f.framebufferWidth,f.framebufferHeight,{format:Jn,type:Pn,colorSpace:t.outputColorSpace,stencilBuffer:x.stencil,resolveDepthBuffer:f.ignoreDepthValues===!1,resolveStencilBuffer:f.ignoreDepthValues===!1,storeMultisampledDepthBuffer:f.ignoreDepthValues===!1,storeMultisampledStencilBuffer:f.ignoreDepthValues===!1})}v.isXRRenderTarget=!0,this.setFoveation(c),l=null,o=await s.requestReferenceSpace(a),Tt.setContext(s),Tt.start(),n.isPresenting=!0,n.dispatchEvent({type:"sessionstart"})}},this.getEnvironmentBlendMode=function(){if(s!==null)return s.environmentBlendMode},this.getDepthTexture=function(){return p.getDepthTexture()};function $(Y){for(let Q=0;Q<Y.removed.length;Q++){let it=Y.removed[Q],gt=w.indexOf(it);gt>=0&&(w[gt]=null,E[gt].disconnect(it))}for(let Q=0;Q<Y.added.length;Q++){let it=Y.added[Q],gt=w.indexOf(it);if(gt===-1){for(let Lt=0;Lt<E.length;Lt++)if(Lt>=w.length){w.push(it),gt=Lt;break}else if(w[Lt]===null){w[Lt]=it,gt=Lt;break}if(gt===-1)break}let ot=E[gt];ot&&ot.connect(it)}}function z(Y,Q){Q===null?Y.matrixWorld.copy(Y.matrix):Y.matrixWorld.multiplyMatrices(Q.matrixWorld,Y.matrix),Y.matrixWorldInverse.copy(Y.matrixWorld).invert()}this.updateCamera=function(Y){if(s===null)return;let Q=Y.near,it=Y.far;p.texture!==null&&(p.depthNear>0&&(Q=p.depthNear),p.depthFar>0&&(it=p.depthFar)),I.near=L.near=C.near=Q,I.far=L.far=C.far=it,(A!==I.near||U!==I.far)&&(s.updateRenderState({depthNear:I.near,depthFar:I.far}),A=I.near,U=I.far),I.layers.mask=Y.layers.mask|6,C.layers.mask=I.layers.mask&-5,L.layers.mask=I.layers.mask&-3;let gt=Y.parent,ot=I.cameras;z(I,gt);for(let Lt=0;Lt<ot.length;Lt++)z(ot[Lt],gt);I.projectionMatrix.copy(C.projectionMatrix),I.projectionMatrixInverse.copy(C.projectionMatrixInverse),P===null&&Y.isPerspectiveCamera&&(P={camera:Y,fov:Y.fov,zoom:Y.zoom}),V(Y,I,gt)};function V(Y,Q,it){it===null?Y.matrix.copy(Q.matrixWorld):(Y.matrix.copy(it.matrixWorld),Y.matrix.invert(),Y.matrix.multiply(Q.matrixWorld)),Y.matrix.decompose(Y.position,Y.quaternion,Y.scale),Y.updateMatrixWorld(!0),Y.projectionMatrix.copy(Q.projectionMatrix),Y.projectionMatrixInverse.copy(Q.projectionMatrixInverse),Y.isPerspectiveCamera&&(Y.fov=Cs*2*Math.atan(1/Y.projectionMatrix.elements[5]),Y.zoom=1)}this.getCamera=function(){return I},this.getFoveation=function(){if(!(u===null&&f===null))return c},this.setFoveation=function(Y){c=Y,u!==null&&(u.fixedFoveation=Y),f!==null&&f.fixedFoveation!==void 0&&(f.fixedFoveation=Y)},this.hasDepthSensing=function(){return p.texture!==null},this.getDepthSensingMesh=function(){return p.getMesh(I)},this.getCameraTexture=function(Y){return g[Y]};let Z=null;function ct(Y,Q){if(h=Q.getViewerPose(l||o),m=Q,h!==null){let it=h.views;f!==null&&(t.setRenderTargetFramebuffer(v,f.framebuffer),t.setRenderTarget(v));let gt=!1;it.length!==I.cameras.length&&(I.cameras.length=0,gt=!0);for(let bt=0;bt<it.length;bt++){let jt=it[bt],Qt=null;if(f!==null)Qt=f.getViewport(jt);else{let me=d.getViewSubImage(u,jt);Qt=me.viewport,bt===0&&(t.setRenderTargetTextures(v,me.colorTexture,me.depthStencilTexture),t.setRenderTarget(v))}let Ut=D[bt];Ut===void 0&&(Ut=new Be,Ut.layers.enable(bt),Ut.viewport=new le,D[bt]=Ut),Ut.matrix.fromArray(jt.transform.matrix),Ut.matrix.decompose(Ut.position,Ut.quaternion,Ut.scale),Ut.projectionMatrix.fromArray(jt.projectionMatrix),Ut.projectionMatrixInverse.copy(Ut.projectionMatrix).invert(),Ut.viewport.set(Qt.x,Qt.y,Qt.width,Qt.height),bt===0&&(I.matrix.copy(Ut.matrix),I.matrix.decompose(I.position,I.quaternion,I.scale)),gt===!0&&I.cameras.push(Ut)}let ot=s.enabledFeatures;if(ot&&ot.includes("depth-sensing")&&s.depthUsage=="gpu-optimized"&&y){d=n.getBinding();let bt=d.getDepthInformation(it[0]);bt&&bt.isValid&&bt.texture&&p.init(bt,s.renderState)}if(ot&&ot.includes("camera-access")&&y){t.state.unbindTexture(),d=n.getBinding();for(let bt=0;bt<it.length;bt++){let jt=it[bt].camera;if(jt){let Qt=g[jt];Qt||(Qt=new Po,g[jt]=Qt);let Ut=d.getCameraImage(jt);Qt.sourceTexture=Ut}}}}for(let it=0;it<E.length;it++){let gt=w[it],ot=E[it];gt!==null&&ot!==void 0&&ot.update(gt,Q,l||o)}Z&&Z(Y,Q),Q.detectedPlanes&&n.dispatchEvent({type:"planesdetected",data:Q}),m=null}let Tt=new om;Tt.setAnimationLoop(ct),this.setAnimationLoop=function(Y){Z=Y},this.dispose=function(){}}},HM=new Bt,gm=new kt;gm.set(-1,0,0,0,1,0,0,0,1);WM=new Uint16Array([12469,15057,12620,14925,13266,14620,13807,14376,14323,13990,14545,13625,14713,13328,14840,12882,14931,12528,14996,12233,15039,11829,15066,11525,15080,11295,15085,10976,15082,10705,15073,10495,13880,14564,13898,14542,13977,14430,14158,14124,14393,13732,14556,13410,14702,12996,14814,12596,14891,12291,14937,11834,14957,11489,14958,11194,14943,10803,14921,10506,14893,10278,14858,9960,14484,14039,14487,14025,14499,13941,14524,13740,14574,13468,14654,13106,14743,12678,14818,12344,14867,11893,14889,11509,14893,11180,14881,10751,14852,10428,14812,10128,14765,9754,14712,9466,14764,13480,14764,13475,14766,13440,14766,13347,14769,13070,14786,12713,14816,12387,14844,11957,14860,11549,14868,11215,14855,10751,14825,10403,14782,10044,14729,9651,14666,9352,14599,9029,14967,12835,14966,12831,14963,12804,14954,12723,14936,12564,14917,12347,14900,11958,14886,11569,14878,11247,14859,10765,14828,10401,14784,10011,14727,9600,14660,9289,14586,8893,14508,8533,15111,12234,15110,12234,15104,12216,15092,12156,15067,12010,15028,11776,14981,11500,14942,11205,14902,10752,14861,10393,14812,9991,14752,9570,14682,9252,14603,8808,14519,8445,14431,8145,15209,11449,15208,11451,15202,11451,15190,11438,15163,11384,15117,11274,15055,10979,14994,10648,14932,10343,14871,9936,14803,9532,14729,9218,14645,8742,14556,8381,14461,8020,14365,7603,15273,10603,15272,10607,15267,10619,15256,10631,15231,10614,15182,10535,15118,10389,15042,10167,14963,9787,14883,9447,14800,9115,14710,8665,14615,8318,14514,7911,14411,7507,14279,7198,15314,9675,15313,9683,15309,9712,15298,9759,15277,9797,15229,9773,15166,9668,15084,9487,14995,9274,14898,8910,14800,8539,14697,8234,14590,7790,14479,7409,14367,7067,14178,6621,15337,8619,15337,8631,15333,8677,15325,8769,15305,8871,15264,8940,15202,8909,15119,8775,15022,8565,14916,8328,14804,8009,14688,7614,14569,7287,14448,6888,14321,6483,14088,6171,15350,7402,15350,7419,15347,7480,15340,7613,15322,7804,15287,7973,15229,8057,15148,8012,15046,7846,14933,7611,14810,7357,14682,7069,14552,6656,14421,6316,14251,5948,14007,5528,15356,5942,15356,5977,15353,6119,15348,6294,15332,6551,15302,6824,15249,7044,15171,7122,15070,7050,14949,6861,14818,6611,14679,6349,14538,6067,14398,5651,14189,5311,13935,4958,15359,4123,15359,4153,15356,4296,15353,4646,15338,5160,15311,5508,15263,5829,15188,6042,15088,6094,14966,6001,14826,5796,14678,5543,14527,5287,14377,4985,14133,4586,13869,4257,15360,1563,15360,1642,15358,2076,15354,2636,15341,3350,15317,4019,15273,4429,15203,4732,15105,4911,14981,4932,14836,4818,14679,4621,14517,4386,14359,4156,14083,3795,13808,3437,15360,122,15360,137,15358,285,15355,636,15344,1274,15322,2177,15281,2765,15215,3223,15120,3451,14995,3569,14846,3567,14681,3466,14511,3305,14344,3121,14037,2800,13753,2467,15360,0,15360,1,15359,21,15355,89,15346,253,15325,479,15287,796,15225,1148,15133,1492,15008,1749,14856,1882,14685,1886,14506,1783,14324,1608,13996,1398,13702,1183]),vi=null;_l=class{constructor(t={}){let{canvas:e=Ip(),context:n=null,depth:s=!0,stencil:r=!1,alpha:o=!1,antialias:a=!1,premultipliedAlpha:c=!0,preserveDrawingBuffer:l=!1,powerPreference:h="default",failIfMajorPerformanceCaveat:d=!1,reversedDepthBuffer:u=!1,outputBufferType:f=Pn}=t;this.isWebGLRenderer=!0;let m;if(n!==null){if(typeof WebGLRenderingContext<"u"&&n instanceof WebGLRenderingContext)throw new Error("THREE.WebGLRenderer: WebGL 1 is not supported since r163.");m=n.getContextAttributes().alpha}else m=o;let y=f,p=new Set([Uc,Fc,Nc]),g=new Set([Pn,ai,Or,ks,Ic,Lc]),x=new Uint32Array(4),M=new Int32Array(4),v={textures:[],min:[],max:[],resolution:[]},E=null,w=null,_=[],b=[],P=null;this.domElement=e,this.debug={checkShaderErrors:!0,diagnostics:{keywords:!1},onShaderError:null},this.autoClear=!0,this.autoClearColor=!0,this.autoClearDepth=!0,this.autoClearStencil=!0,this.sortObjects=!0,this.clippingPlanes=[],this.localClippingEnabled=!1,this.toneMapping=_i,this.toneMappingExposure=1,this.transmissionResolutionScale=1;let C=this,L=!1,D=null,I=null,A=null,U=null;this._outputColorSpace=Pe;let O=0,B=0,$=null,z=-1,V=null,Z=new le,ct=new le,Tt=null,Y=new Ft(0),Q=0,it=e.width,gt=e.height,ot=1,Lt=null,re=null,bt=new le(0,0,it,gt),jt=new le(0,0,it,gt),Qt=!1,Ut=new cs,me=new fc,ae=!1,Re=!1,de=new Bt,li=new H,Ve=new le,kn={background:null,fog:null,environment:null,overrideMaterial:null,isScene:!0},zn=!1;function Hn(){return $===null?ot:1}let k=n;function Gn(T,F){return e.getContext(T,F)}let be,Se,_t,Ue,Nt,Ht,R,S,W,st,nt,lt,pt,j,tt,ut,N,et,J,dt,at,ht,It;try{let T={alpha:!0,depth:s,stencil:r,antialias:a,premultipliedAlpha:c,preserveDrawingBuffer:l,powerPreference:h,failIfMajorPerformanceCaveat:d};if("setAttribute"in e&&e.setAttribute("data-engine",`three.js r${"187"}`),e.addEventListener("webglcontextlost",Dt,!1),e.addEventListener("webglcontextrestored",Wt,!1),e.addEventListener("webglcontextcreationerror",yt,!1),k===null){let F="webgl2";if(k=Gn(F,T),k===null)throw Gn(F)?new Error("THREE.WebGLRenderer: Error creating WebGL context with your selected attributes."):new Error("THREE.WebGLRenderer: Error creating WebGL context.")}Xt()}catch(T){throw e.removeEventListener("webglcontextlost",Dt,!1),e.removeEventListener("webglcontextrestored",Wt,!1),e.removeEventListener("webglcontextcreationerror",yt,!1),Ot("WebGLRenderer: "+T.message),T}function Xt(){be=new nv(k),be.init(),at=new BM(k,be),Se=new Xy(k,be,t,at),_t=new UM(k,be),Se.reversedDepthBuffer&&u&&_t.buffers.depth.setReversed(!0),I=k.createFramebuffer(),A=k.createFramebuffer(),U=k.createFramebuffer(),Ue=new rv(k),Nt=new bM,Ht=new OM(k,be,_t,Nt,Se,at,Ue),R=new ev(C),S=new ax(k),ht=new Vy(k,S),W=new iv(k,S,Ue,ht),st=new av(k,W,S,ht,Ue),et=new ov(k,Se,Ht),tt=new qy(Nt),nt=new MM(C,R,be,Se,ht,tt),lt=new GM(C,Nt),pt=new TM,j=new PM(be),N=new Gy(C,R,_t,st,m,c),ut=new FM(C,st,Se),It=new VM(k,Ue,Se,_t),J=new Wy(k,be,Ue),dt=new sv(k,be,Ue),Ue.programs=nt.programs,C.capabilities=Se,C.extensions=be,C.properties=Nt,C.renderLists=pt,C.shadowMap=ut,C.state=_t,C.info=Ue}y!==Pn&&(P=new lv(y,e.width,e.height,a,s,r));let rt=new Ou(C,k);this.xr=rt,this.getContext=function(){return k},this.getContextAttributes=function(){return k.getContextAttributes()},this.forceContextLoss=function(){let T=be.get("WEBGL_lose_context");T&&T.loseContext()},this.forceContextRestore=function(){let T=be.get("WEBGL_lose_context");T&&T.restoreContext()},this.getPixelRatio=function(){return ot},this.setPixelRatio=function(T){T!==void 0&&(ot=T,this.setSize(it,gt,!1))},this.getSize=function(T){return T.set(it,gt)},this.setSize=function(T,F,K=!0){if(rt.isPresenting){Pt("WebGLRenderer: Can't change size while VR device is presenting.");return}it=T,gt=F,e.width=Math.floor(T*ot),e.height=Math.floor(F*ot),K===!0&&(e.style.width=T+"px",e.style.height=F+"px"),P!==null&&P.setSize(e.width,e.height),this.setViewport(0,0,T,F)},this.getDrawingBufferSize=function(T){return T.set(it*ot,gt*ot).floor()},this.setDrawingBufferSize=function(T,F,K){it=T,gt=F,ot=K,e.width=Math.floor(T*K),e.height=Math.floor(F*K),this.setViewport(0,0,T,F)},this.setEffects=function(T){if(y===Pn){Ot("WebGLRenderer: setEffects() requires outputBufferType set to HalfFloatType or FloatType.");return}if(T){for(let F=0;F<T.length;F++)if(T[F].isOutputPass===!0){Pt("WebGLRenderer: OutputPass is not needed in setEffects(). Tone mapping and color space conversion are applied automatically.");break}}P.setEffects(T||[])},this.getCurrentViewport=function(T){return T.copy(Z)},this.getViewport=function(T){return T.copy(bt)},this.setViewport=function(T,F,K,G){T.isVector4?bt.set(T.x,T.y,T.z,T.w):bt.set(T,F,K,G),_t.viewport(Z.copy(bt).multiplyScalar(Hn()).round())},this.getScissor=function(T){return T.copy(jt)},this.setScissor=function(T,F,K,G){T.isVector4?jt.set(T.x,T.y,T.z,T.w):jt.set(T,F,K,G),_t.scissor(ct.copy(jt).multiplyScalar(Hn()).round())},this.getScissorTest=function(){return Qt},this.setScissorTest=function(T){_t.setScissorTest(Qt=T)},this.setOpaqueSort=function(T){Lt=T},this.setTransparentSort=function(T){re=T},this.getClearColor=function(T){return T.copy(N.getClearColor())},this.setClearColor=function(){N.setClearColor(...arguments)},this.getClearAlpha=function(){return N.getClearAlpha()},this.setClearAlpha=function(){N.setClearAlpha(...arguments)},this.clear=function(T=!0,F=!0,K=!0){let G=0;if(T){let X=!1;if($!==null){let mt=$.texture.format;X=p.has(mt)}if(X){let mt=$.texture.type,wt=g.has(mt),ft=N.getClearColor(),Mt=N.getClearAlpha(),Ct=ft.r,Gt=ft.g,te=ft.b;wt?(x[0]=Ct,x[1]=Gt,x[2]=te,x[3]=Mt,k.clearBufferuiv(k.COLOR,0,x)):(M[0]=Ct,M[1]=Gt,M[2]=te,M[3]=Mt,k.clearBufferiv(k.COLOR,0,M))}else G|=k.COLOR_BUFFER_BIT}F&&(G|=k.DEPTH_BUFFER_BIT,this.state.buffers.depth.setMask(!0)),K&&(G|=k.STENCIL_BUFFER_BIT,this.state.buffers.stencil.setMask(4294967295)),G!==0&&k.clear(G)},this.clearColor=function(){this.clear(!0,!1,!1)},this.clearDepth=function(){this.clear(!1,!0,!1)},this.clearStencil=function(){this.clear(!1,!1,!0)},this.setNodesHandler=function(T){T.setRenderer(this),D=T},this.dispose=function(){e.removeEventListener("webglcontextlost",Dt,!1),e.removeEventListener("webglcontextrestored",Wt,!1),e.removeEventListener("webglcontextcreationerror",yt,!1),N.dispose(),pt.dispose(),j.dispose(),Ht.dispose(),Nt.dispose(),R.dispose(),st.dispose(),W.dispose(),ht.dispose(),It.dispose(),nt.dispose(),rt.dispose(),rt.removeEventListener("sessionstart",Ed),rt.removeEventListener("sessionend",Ad),ms.stop()};function Dt(T){T.preventDefault(),mo("WebGLRenderer: Context Lost."),L=!0}function Wt(){mo("WebGLRenderer: Context Restored."),L=!1;let T=Ue.autoReset,F=ut.enabled,K=ut.autoUpdate,G=ut.needsUpdate,X=ut.type;Xt(),Ue.autoReset=T,ut.enabled=F,ut.autoUpdate=K,ut.needsUpdate=G,ut.type=X}function yt(T){Ot("WebGLRenderer: A WebGL context could not be created. Reason: ",T.statusMessage)}function ce(T){let F=T.target;F.removeEventListener("dispose",ce),We(F)}function We(T){Yi(T),Nt.remove(T)}function Yi(T){let F=Nt.get(T).programs;F!==void 0&&(F.forEach(function(K){nt.releaseProgram(K)}),T.isShaderMaterial&&nt.releaseShaderCache(T))}this.renderBufferDirect=function(T,F,K,G,X,mt){F===null&&(F=kn);let wt=X.isMesh&&X.matrixWorld.determinantAffine()<0,ft=Zm(T,F,K,G,X);_t.setMaterial(G,wt);let Mt=K.index,Ct=1;if(G.wireframe===!0){if(Mt=W.getWireframeAttribute(K),Mt===void 0)return;Ct=2}let Gt=K.drawRange,te=K.attributes.position,Et=Gt.start*Ct,ee=(Gt.start+Gt.count)*Ct;mt!==null&&(Et=Math.max(Et,mt.start*Ct),ee=Math.min(ee,(mt.start+mt.count)*Ct)),Mt!==null?(Et=Math.max(Et,0),ee=Math.min(ee,Mt.count)):te!=null&&(Et=Math.max(Et,0),ee=Math.min(ee,te.count));let De=ee-Et;if(De<0||De===1/0)return;ht.setup(X,G,ft,K,Mt);let ye,ge=J;if(Mt!==null&&(ye=S.get(Mt),ge=dt,ge.setIndex(ye)),X.isMesh)G.wireframe===!0?(_t.setLineWidth(G.wireframeLinewidth*Hn()),ge.setMode(k.LINES)):ge.setMode(k.TRIANGLES);else if(X.isLine){let tn=G.linewidth;tn===void 0&&(tn=1),_t.setLineWidth(tn*Hn()),X.isLineSegments?ge.setMode(k.LINES):X.isLineLoop?ge.setMode(k.LINE_LOOP):ge.setMode(k.LINE_STRIP)}else X.isPoints?ge.setMode(k.POINTS):X.isSprite&&ge.setMode(k.TRIANGLES);if(X.isBatchedMesh)if(be.get("WEBGL_multi_draw"))ge.renderMultiDraw(X._multiDrawStarts,X._multiDrawCounts,X._multiDrawCount);else{let tn=X._multiDrawStarts,At=X._multiDrawCounts,cn=X._multiDrawCount,se=Mt?S.get(Mt).bytesPerElement:1,gs=Nt.get(G).currentProgram.getUniforms();for(let en=0;en<cn;en++)gs.setValue(k,"_gl_DrawID",en),ge.render(tn[en]/se,At[en])}else if(X.isInstancedMesh)ge.renderInstances(Et,De,X.count);else if(K.isInstancedBufferGeometry){let tn=K._maxInstanceCount!==void 0?K._maxInstanceCount:1/0,At=Math.min(K.instanceCount,tn);ge.renderInstances(Et,De,At)}else ge.render(Et,De)};function wd(T,F,K,G){D!==null&&T.isNodeMaterial&&D.setObject(G,T),ae===!0&&tt.setState(T,K,!1),T.transparent===!0&&T.side===Zn&&T.forceSinglePass===!1?(T.side=vn,T.needsUpdate=!0,Yr(T,F,G),T.side=Kn,T.needsUpdate=!0,Yr(T,F,G),T.side=Zn):Yr(T,F,G)}this.compile=function(T,F,K=null){K===null&&(K=T),D!==null&&D.renderStart(T,F,K),w=j.get(K),w.init(F),b.push(w),K.traverseVisible(function(X){X.isLight&&X.layers.test(F.layers)&&(w.pushLight(X),X.castShadow&&w.pushShadow(X))}),T!==K&&T.traverseVisible(function(X){X.isLight&&X.layers.test(F.layers)&&(w.pushLight(X),X.castShadow&&w.pushShadow(X))}),w.setupLights(),D!==null&&D.updateLights(w.state.lightsArray),Re=this.localClippingEnabled,ae=tt.init(this.clippingPlanes,Re),ae===!0&&tt.setGlobalState(this.clippingPlanes,F),D!==null&&ut.render(w.state.shadowsArray,K,F);let G=new Set;return T.traverse(function(X){if(!(X.isMesh||X.isPoints||X.isLine||X.isSprite))return;let mt=X.material;if(mt)if(Array.isArray(mt))for(let wt=0;wt<mt.length;wt++){let ft=mt[wt];wd(ft,K,F,X),G.add(ft)}else wd(mt,K,F,X),G.add(mt)}),w=b.pop(),D!==null&&D.renderEnd(),G},this.compileAsync=function(T,F,K=null){let G=this.compile(T,F,K);return new Promise(X=>{function mt(){if(G.forEach(function(wt){let Mt=Nt.get(wt).currentProgram;(Mt===void 0||Mt.isReady())&&G.delete(wt)}),G.size===0){X(T);return}setTimeout(mt,10)}be.get("KHR_parallel_shader_compile")!==null?mt():setTimeout(mt,10)})};let Ul=null;function Ym(T){Ul&&Ul(T)}function Ed(){ms.stop()}function Ad(){ms.start()}let ms=new om;ms.setAnimationLoop(Ym),typeof self<"u"&&ms.setContext(self),this.setAnimationLoop=function(T){Ul=T,rt.setAnimationLoop(T),T===null?ms.stop():ms.start()},rt.addEventListener("sessionstart",Ed),rt.addEventListener("sessionend",Ad),this.render=function(T,F){if(F!==void 0&&F.isCamera!==!0){Ot("WebGLRenderer.render: camera is not an instance of THREE.Camera.");return}if(L===!0)return;D!==null&&D.renderStart(T,F);let K=rt.enabled===!0&&rt.isPresenting===!0,G=P!==null&&($===null||K)&&P.begin(C,$);if(T.matrixWorldAutoUpdate===!0&&T.updateMatrixWorld(),F.parent===null&&F.matrixWorldAutoUpdate===!0&&F.updateMatrixWorld(),rt.enabled===!0&&rt.isPresenting===!0&&(P===null||P.isCompositing()===!1)&&(rt.cameraAutoUpdate===!0&&rt.updateCamera(F),F=rt.getCamera()),T.isScene===!0&&T.onBeforeRender(C,T,F,$),w=j.get(T,b.length),w.init(F),w.state.textureUnits=Ht.getTextureUnits(),b.push(w),de.multiplyMatrices(F.projectionMatrix,F.matrixWorldInverse),F.isArrayCamera?me.setFromArrayCamera(F):Ut.setFromProjectionMatrix(de,Yn,F.reversedDepth),Re=this.localClippingEnabled,ae=tt.init(this.clippingPlanes,Re),E=pt.get(T,_.length),E.init(),_.push(E),this.info.render.frame++,rt.enabled===!0&&rt.isPresenting===!0){let wt=C.xr.getDepthSensingMesh();wt!==null&&Ol(wt,F,-1/0,C.sortObjects)}Ol(T,F,0,C.sortObjects),E.finish(),D!==null&&D.updateLights(w.state.lightsArray),C.sortObjects===!0&&E.sort(Lt,re),zn=rt.enabled===!1||rt.isPresenting===!1||rt.hasDepthSensing()===!1,zn&&N.addToRenderList(E,T),this.info.autoReset===!0&&this.info.reset(),ae===!0&&tt.beginShadows();let X=w.state.shadowsArray;if(ut.render(X,T,F),ae===!0&&tt.endShadows(),(G&&P.hasRenderPass())===!1){let wt=E.opaque,ft=E.transmissive;if(w.setupLights(),F.isArrayCamera){let Mt=F.cameras;if(ft.length>0)for(let Ct=0,Gt=Mt.length;Ct<Gt;Ct++){let te=Mt[Ct];Cd(wt,ft,T,te)}zn&&N.render(T);for(let Ct=0,Gt=Mt.length;Ct<Gt;Ct++){let te=Mt[Ct];Rd(E,T,te,te.viewport)}}else ft.length>0&&Cd(wt,ft,T,F),zn&&N.render(T),Rd(E,T,F)}$!==null&&B===0&&(Ht.updateMultisampleRenderTarget($),Ht.updateRenderTargetMipmap($)),G&&P.end(C),T.isScene===!0&&T.onAfterRender(C,T,F),ht.resetDefaultState(),z=-1,V=null,b.pop(),b.length>0?(w=b[b.length-1],Ht.setTextureUnits(w.state.textureUnits),ae===!0&&tt.setGlobalState(C.clippingPlanes,w.state.camera)):w=null,_.pop(),_.length>0?E=_[_.length-1]:E=null,D!==null&&D.renderEnd()};function Ol(T,F,K,G){if(T.visible===!1)return;if(T.layers.test(F.layers)){if(T.isGroup)K=T.renderOrder;else if(T.isLOD)T.autoUpdate===!0&&T.update(F);else if(T.isLight)w.pushLight(T),T.castShadow&&w.pushShadow(T);else if(T.isSprite){let wt=F.isArrayCamera?me:Ut;if(!T.frustumCulled||T.intersectsFrustum(wt)){G&&Ve.setFromMatrixPosition(T.matrixWorld).applyMatrix4(de);let ft=st.update(T),Mt=T.material;Mt.visible&&E.push(T,ft,Mt,K,Ve.z,null,F)}}else if(T.isMesh||T.isLine||T.isPoints){let wt=F.isArrayCamera?me:Ut;if(!T.frustumCulled||T.intersectsFrustum(wt)){let ft=st.update(T),Mt=T.material;if(G&&(T.boundingSphere!==void 0?(T.boundingSphere===null&&T.computeBoundingSphere(),Ve.copy(T.boundingSphere.center)):(ft.boundingSphere===null&&ft.computeBoundingSphere(),Ve.copy(ft.boundingSphere.center)),Ve.applyMatrix4(T.matrixWorld).applyMatrix4(de)),Array.isArray(Mt)){let Ct=ft.groups;for(let Gt=0,te=Ct.length;Gt<te;Gt++){let Et=Ct[Gt],ee=Mt[Et.materialIndex];ee&&ee.visible&&E.push(T,ft,ee,K,Ve.z,Et,F)}}else Mt.visible&&E.push(T,ft,Mt,K,Ve.z,null,F)}}}let mt=T.children;for(let wt=0,ft=mt.length;wt<ft;wt++)Ol(mt[wt],F,K,G)}function Rd(T,F,K,G){let{opaque:X,transmissive:mt,transparent:wt}=T;w.setupLightsView(K),ae===!0&&tt.setGlobalState(C.clippingPlanes,K),G&&_t.viewport(Z.copy(G)),X.length>0&&la(X,F,K),mt.length>0&&la(mt,F,K),wt.length>0&&la(wt,F,K),_t.buffers.depth.setTest(!0),_t.buffers.depth.setMask(!0),_t.buffers.color.setMask(!0),_t.setPolygonOffset(!1)}function Cd(T,F,K,G){if((K.isScene===!0?K.overrideMaterial:null)!==null)return;if(w.state.transmissionRenderTarget[G.id]===void 0){let Et=be.has("EXT_color_buffer_half_float")||be.has("EXT_color_buffer_float");w.state.transmissionRenderTarget[G.id]=new On(1,1,{generateMipmaps:!0,type:Et?ci:Pn,minFilter:$n,samples:Math.max(4,Se.samples),stencilBuffer:r,resolveDepthBuffer:!1,resolveStencilBuffer:!1,storeMultisampledDepthBuffer:!1,storeMultisampledStencilBuffer:!1,colorSpace:Yt.workingColorSpace})}let mt=w.state.transmissionRenderTarget[G.id],wt=G.viewport||Z;mt.setSize(wt.z*C.transmissionResolutionScale,wt.w*C.transmissionResolutionScale);let ft=C.getRenderTarget(),Mt=C.getActiveCubeFace(),Ct=C.getActiveMipmapLevel();C.setRenderTarget(mt),C.getClearColor(Y),Q=C.getClearAlpha(),Q<1&&C.setClearColor(16777215,.5),C.clear(),zn&&N.render(K);let Gt=C.toneMapping;C.toneMapping=_i;let te=G.viewport;if(G.viewport!==void 0&&(G.viewport=void 0),w.setupLightsView(G),ae===!0&&tt.setGlobalState(C.clippingPlanes,G),la(T,K,G),Ht.updateMultisampleRenderTarget(mt),Ht.updateRenderTargetMipmap(mt),be.has("WEBGL_multisampled_render_to_texture")===!1){let Et=!1;for(let ee=0,De=F.length;ee<De;ee++){let ye=F[ee],{object:ge,geometry:tn,material:At,group:cn}=ye;if(At.side===Zn&&ge.layers.test(G.layers)){let se=At.side;At.side=vn,At.needsUpdate=!0,Pd(ge,K,G,tn,At,cn),At.side=se,At.needsUpdate=!0,Et=!0}}Et===!0&&(Ht.updateMultisampleRenderTarget(mt),Ht.updateRenderTargetMipmap(mt))}C.setRenderTarget(ft,Mt,Ct),C.setClearColor(Y,Q),te!==void 0&&(G.viewport=te),C.toneMapping=Gt}function la(T,F,K){let G=F.isScene===!0?F.overrideMaterial:null;for(let X=0,mt=T.length;X<mt;X++){let wt=T[X],{object:ft,geometry:Mt,group:Ct}=wt,Gt=wt.material;Gt.allowOverride===!0&&G!==null&&(Gt=G),ft.layers.test(K.layers)&&Pd(ft,F,K,Mt,Gt,Ct)}}function Pd(T,F,K,G,X,mt){D!==null&&X.isNodeMaterial&&D.setObject(T,X),T.onBeforeRender(C,F,K,G,X,mt),T.modelViewMatrix.multiplyMatrices(K.matrixWorldInverse,T.matrixWorld),T.normalMatrix.getNormalMatrix(T.modelViewMatrix),X.onBeforeRender(C,F,K,G,T,mt),X.transparent===!0&&X.side===Zn&&X.forceSinglePass===!1?(X.side=vn,X.needsUpdate=!0,C.renderBufferDirect(K,F,G,X,T,mt),X.side=Kn,X.needsUpdate=!0,C.renderBufferDirect(K,F,G,X,T,mt),X.side=Zn):C.renderBufferDirect(K,F,G,X,T,mt),T.onAfterRender(C,F,K,G,X,mt)}function Id(T){let F=0;for(let K of T)K.texture!==null&&F++;return F}function Yr(T,F,K){F.isScene!==!0&&(F=kn);let G=Nt.get(T),X=w.state.lights,mt=w.state.shadowsArray,wt=X.state.version,ft=nt.getParameters(T,X.state,mt,F,K,w.state.lightProbeGridArray),Mt=nt.getProgramCacheKey(ft),Ct=G.programs;G.environment=T.isMeshStandardMaterial||T.isMeshLambertMaterial||T.isMeshPhongMaterial?F.environment:null,G.fog=F.fog;let Gt=T.isMeshStandardMaterial||T.isMeshLambertMaterial&&!T.envMap||T.isMeshPhongMaterial&&!T.envMap;G.envMap=R.get(T.envMap||G.environment,Gt),G.envMapRotation=G.environment!==null&&T.envMap===null?F.environmentRotation:T.envMapRotation,Ct===void 0&&(T.addEventListener("dispose",ce),Ct=new Map,G.programs=Ct,G.programVariants=new Map);let te=Ct.get(Mt);if(te!==void 0){if(G.currentProgram===te&&G.lightsStateVersion===wt)return Dd(T,ft),te}else ft.uniforms=nt.getUniforms(T),D!==null&&T.isNodeMaterial&&D.build(T,K,ft),T.onBeforeCompile(ft,C),te=nt.acquireProgram(ft,Mt),Ct.set(Mt,te),G.uniforms=ft.uniforms;let Et=G.uniforms;return(!T.isShaderMaterial&&!T.isRawShaderMaterial||T.clipping===!0)&&(Et.clippingPlanes=tt.uniform),Dd(T,ft),G.needsLights=Jm(T),G.lightsStateVersion=wt,G.needsLights&&(Et.ambientLightColor.value=X.state.ambient,Et.lightProbe.value=X.state.probe,Et.sunLights.value=X.state.sun,Et.sunLightShadows.value=X.state.sunShadow,Et.directionalLights.value=X.state.directional,Et.directionalLightShadows.value=X.state.directionalShadow,Et.spotLights.value=X.state.spot,Et.spotLightShadows.value=X.state.spotShadow,Et.rectAreaLights.value=X.state.rectArea,Et.ltc_1.value=X.state.rectAreaLTC1,Et.ltc_2.value=X.state.rectAreaLTC2,Et.pointLights.value=X.state.point,Et.pointLightShadows.value=X.state.pointShadow,Et.hemisphereLights.value=X.state.hemi,Et.sunShadowMatrix.value=X.state.sunShadowMatrix,Et.sunShadowCascade.value=X.state.sunShadowCascade,Et.directionalShadowMatrix.value=X.state.directionalShadowMatrix,Et.spotLightMatrix.value=X.state.spotLightMatrix,Et.spotLightMap.value=X.state.spotLightMap,Et.pointShadowMatrix.value=X.state.pointShadowMatrix),G.numLightProbeGrids=Id(w.state.lightProbeGridArray),G.currentProgram=te,G.uniformsList=null,te}function Km(T,F,K,G,X){let mt=Nt.get(T),wt=mt.currentProgram.id+","+G+","+X,ft=mt.programVariants.get(wt);return ft===void 0?(ft=Yr(T,F,K),mt.programVariants.set(wt,ft)):(mt.currentProgram=ft,mt.uniformsList=null,mt.outputColorSpace=G,mt.toneMapping=X),ft}function Ld(T){if(T.uniformsList===null){let F=T.currentProgram.getUniforms();T.uniformsList=kr.seqWithValue(F.seq,T.uniforms)}return T.uniformsList}function Dd(T,F){let K=Nt.get(T);K.outputColorSpace=F.outputColorSpace,K.batching=F.batching,K.batchingColor=F.batchingColor,K.instancing=F.instancing,K.instancingColor=F.instancingColor,K.instancingMorph=F.instancingMorph,K.skinning=F.skinning,K.morphTargets=F.morphTargets,K.morphNormals=F.morphNormals,K.morphColors=F.morphColors,K.morphTargetsCount=F.morphTargetsCount,K.numClippingPlanes=F.numClippingPlanes,K.numIntersection=F.numClipIntersection,K.vertexAlphas=F.vertexAlphas,K.vertexTangents=F.vertexTangents,K.toneMapping=F.toneMapping}function Zm(T,F,K,G,X){F.isScene!==!0&&(F=kn),Ht.resetTextureUnits();let mt=F.fog,wt=G.isMeshStandardMaterial||G.isMeshLambertMaterial||G.isMeshPhongMaterial?F.environment:null,ft=$===null?C.outputColorSpace:$.isXRRenderTarget===!0?$.texture.colorSpace:Yt.workingColorSpace,Mt=G.isMeshStandardMaterial||G.isMeshLambertMaterial&&!G.envMap||G.isMeshPhongMaterial&&!G.envMap,Ct=R.get(G.envMap||wt,Mt),Gt=G.vertexColors===!0&&!!K.attributes.color&&K.attributes.color.itemSize===4,te=!!K.attributes.tangent&&(!!G.normalMap||G.anisotropy>0),Et=!!K.morphAttributes.position,ee=!!K.morphAttributes.normal,De=!!K.morphAttributes.color,ye=_i;G.toneMapped&&($===null||$.isXRRenderTarget===!0)&&(ye=C.toneMapping);let ge=K.morphAttributes.position||K.morphAttributes.normal||K.morphAttributes.color,tn=ge!==void 0?ge.length:0,At=Nt.get(G),cn=w.state.lights;if(ae===!0&&(Re===!0||T!==V)){let we=T===V&&G.id===z;tt.setState(G,T,we)}let se=!1,gs=!1;G.version===At.__version?At.needsLights&&At.lightsStateVersion!==cn.state.version||X.isBatchedMesh&&At.batching===!1||!X.isBatchedMesh&&At.batching===!0||X.isBatchedMesh&&At.batchingColor===!0&&X._colorsTexture===null||X.isBatchedMesh&&At.batchingColor===!1&&X._colorsTexture!==null||X.isInstancedMesh&&At.instancing===!1||!X.isInstancedMesh&&At.instancing===!0||X.isSkinnedMesh&&At.skinning===!1||!X.isSkinnedMesh&&At.skinning===!0||X.isInstancedMesh&&At.instancingColor===!0&&X.instanceColor===null||X.isInstancedMesh&&At.instancingColor===!1&&X.instanceColor!==null||X.isInstancedMesh&&At.instancingMorph===!0&&X.morphTexture===null||X.isInstancedMesh&&At.instancingMorph===!1&&X.morphTexture!==null||At.envMap!==Ct||G.fog===!0&&At.fog!==mt||At.numClippingPlanes!==void 0&&(At.numClippingPlanes!==tt.numPlanes||At.numIntersection!==tt.numIntersection)||At.vertexAlphas!==Gt||At.vertexTangents!==te||At.morphTargets!==Et||At.morphNormals!==ee||At.morphColors!==De||At.morphTargetsCount!==tn||At.numLightProbeGrids!==Id(w.state.lightProbeGridArray)?se=!0:(At.outputColorSpace!==ft||At.toneMapping!==ye)&&(gs=!0):(se=!0,At.__version=G.version);let en=At.currentProgram;(se===!0||gs===!0)&&(en=gs===!0?Km(G,F,X,ft,ye):Yr(G,F,X),D&&G.isNodeMaterial&&D.onUpdateProgram(G,en,At));let ha=!1,Ki=!1,xs=!1,ne=en.getUniforms(),Ze=At.uniforms;if(_t.useProgram(en.program)&&(ha=!0,Ki=!0,xs=!0),G.id!==z&&(z=G.id,Ki=!0),ha||V!==T){_t.buffers.depth.getReversed()&&T.reversedDepth!==!0&&(T._reversedDepth=!0,T.updateProjectionMatrix()),ne.setValue(k,"projectionMatrix",T.projectionMatrix),ne.setValue(k,"viewMatrix",T.matrixWorldInverse);let Xe=ne.map.cameraPosition;Xe!==void 0&&Xe.setValue(k,li.setFromMatrixPosition(T.matrixWorld)),Se.logarithmicDepthBuffer&&ne.setValue(k,"logDepthBufFC",2/(Math.log(T.far+1)/Math.LN2)),(G.isMeshPhongMaterial||G.isMeshToonMaterial||G.isMeshLambertMaterial||G.isMeshBasicMaterial||G.isMeshStandardMaterial||G.isShaderMaterial)&&ne.setValue(k,"isOrthographic",T.isOrthographicCamera===!0),V!==T&&(V=T,Ki=!0,xs=!0)}if(At.needsLights&&(cn.state.sunShadowMap.length>0&&ne.setValue(k,"sunShadowMap",cn.state.sunShadowMap,Ht),cn.state.directionalShadowMap.length>0&&ne.setValue(k,"directionalShadowMap",cn.state.directionalShadowMap,Ht),cn.state.spotShadowMap.length>0&&ne.setValue(k,"spotShadowMap",cn.state.spotShadowMap,Ht),cn.state.pointShadowMap.length>0&&ne.setValue(k,"pointShadowMap",cn.state.pointShadowMap,Ht)),X.isSkinnedMesh){ne.setOptional(k,X,"bindMatrix"),ne.setOptional(k,X,"bindMatrixInverse");let we=X.skeleton;we&&(we.boneTexture===null&&we.computeBoneTexture(),ne.setValue(k,"boneTexture",we.boneTexture,Ht))}X.isBatchedMesh&&(ne.setOptional(k,X,"batchingTexture"),ne.setValue(k,"batchingTexture",X._matricesTexture,Ht),ne.setOptional(k,X,"batchingIdTexture"),ne.setValue(k,"batchingIdTexture",X._indirectTexture,Ht),ne.setOptional(k,X,"batchingColorTexture"),X._colorsTexture!==null&&ne.setValue(k,"batchingColorTexture",X._colorsTexture,Ht));let Qn=K.morphAttributes;if((Qn.position!==void 0||Qn.normal!==void 0||Qn.color!==void 0)&&et.update(X,K,en),(Ki||At.receiveShadow!==X.receiveShadow)&&(At.receiveShadow=X.receiveShadow,ne.setValue(k,"receiveShadow",X.receiveShadow)),(G.isMeshStandardMaterial||G.isMeshLambertMaterial||G.isMeshPhongMaterial)&&G.envMap===null&&F.environment!==null&&(Ze.envMapIntensity.value=F.environmentIntensity),Ze.dfgLUT!==void 0&&(Ze.dfgLUT.value=XM()),Ki){if(ne.setValue(k,"toneMappingExposure",C.toneMappingExposure),At.needsLights&&$m(Ze,xs),mt&&G.fog===!0&&lt.refreshFogUniforms(Ze,mt),lt.refreshMaterialUniforms(Ze,G,ot,gt,w.state.transmissionRenderTarget[T.id]),At.needsLights&&At.numLightProbeGrids>0){let we=v,Xe=0;for(let wi of w.state.lightProbeGridArray)wi.texture!==null&&(we.textures[Xe]=wi.texture,we.min[Xe]=wi.boundingBox.min,we.max[Xe]=wi.boundingBox.max,we.resolution[Xe]=wi.resolution,Xe++);for(let wi in we)we[wi].length=Xe;Ze.probesSH.value=we.textures,Ze.probesMin.value=we.min,Ze.probesMax.value=we.max,Ze.probesResolution.value=we.resolution}kr.upload(k,Ld(At),Ze,Ht)}if(G.isShaderMaterial&&G.uniformsNeedUpdate===!0&&(kr.upload(k,Ld(At),Ze,Ht),G.uniformsNeedUpdate=!1),G.isSpriteMaterial&&ne.setValue(k,"center",X.center),ne.setValue(k,"modelViewMatrix",X.modelViewMatrix),ne.setValue(k,"normalMatrix",X.normalMatrix),ne.setValue(k,"modelMatrix",X.matrixWorld),G.uniformsGroups!==void 0){let we=G.uniformsGroups;for(let Xe=0,wi=we.length;Xe<wi;Xe++){let Fd=we[Xe];It.update(Fd,en),It.bind(Fd,en)}}return en}function $m(T,F){T.ambientLightColor.needsUpdate=F,T.lightProbe.needsUpdate=F,T.sunLights.needsUpdate=F,T.sunLightShadows.needsUpdate=F,T.directionalLights.needsUpdate=F,T.directionalLightShadows.needsUpdate=F,T.pointLights.needsUpdate=F,T.pointLightShadows.needsUpdate=F,T.spotLights.needsUpdate=F,T.spotLightShadows.needsUpdate=F,T.rectAreaLights.needsUpdate=F,T.hemisphereLights.needsUpdate=F}function Jm(T){return T.isMeshLambertMaterial||T.isMeshToonMaterial||T.isMeshPhongMaterial||T.isMeshStandardMaterial||T.isShadowMaterial||T.isShaderMaterial&&T.lights===!0}this.getActiveCubeFace=function(){return O},this.getActiveMipmapLevel=function(){return B},this.getRenderTarget=function(){return $},this.setRenderTargetTextures=function(T,F,K){let G=Nt.get(T);G.__autoAllocateDepthBuffer=T.resolveDepthBuffer===!1,G.__autoAllocateDepthBuffer===!1&&(G.__useRenderToTexture=!1),Nt.get(T.texture).__webglTexture=F,Nt.get(T.depthTexture).__webglTexture=G.__autoAllocateDepthBuffer?void 0:K,G.__hasExternalTextures=!0},this.setRenderTargetFramebuffer=function(T,F){let K=Nt.get(T);K.__webglFramebuffer=F,K.__useDefaultFramebuffer=F===void 0},this.setRenderTarget=function(T,F=0,K=0){$=T,O=F,B=K;let G=null,X=!1,mt=!1;if(T){let ft=Nt.get(T);if(ft.__useDefaultFramebuffer!==void 0){_t.bindFramebuffer(k.FRAMEBUFFER,ft.__webglFramebuffer),Z.copy(T.viewport),ct.copy(T.scissor),Tt=T.scissorTest,_t.viewport(Z),_t.scissor(ct),_t.setScissorTest(Tt),z=-1;return}else if(ft.__webglFramebuffer===void 0)Ht.setupRenderTarget(T);else if(ft.__hasExternalTextures)Ht.rebindTextures(T,Nt.get(T.texture).__webglTexture,Nt.get(T.depthTexture).__webglTexture);else if(T.depthBuffer){let Gt=T.depthTexture;if(ft.__boundDepthTexture!==Gt){if(Gt!==null&&Nt.has(Gt)&&(T.width!==Gt.image.width||T.height!==Gt.image.height))throw new Error("THREE.WebGLRenderer: Attached DepthTexture is initialized to the incorrect size.");Ht.setupDepthRenderbuffer(T)}}let Mt=T.texture;(Mt.isData3DTexture||Mt.isDataArrayTexture||Mt.isCompressedArrayTexture)&&(mt=!0);let Ct=Nt.get(T).__webglFramebuffer;T.isWebGLCubeRenderTarget?(Array.isArray(Ct[F])?G=Ct[F][K]:G=Ct[F],X=!0):T.samples>0&&Ht.useMultisampledRTT(T)===!1?G=Nt.get(T).__webglMultisampledFramebuffer:Array.isArray(Ct)?G=Ct[K]:G=Ct,Z.copy(T.viewport),ct.copy(T.scissor),Tt=T.scissorTest}else Z.copy(bt).multiplyScalar(ot).floor(),ct.copy(jt).multiplyScalar(ot).floor(),Tt=Qt;if(K!==0&&(G=I),_t.bindFramebuffer(k.FRAMEBUFFER,G)&&_t.drawBuffers(T,G),_t.viewport(Z),_t.scissor(ct),_t.setScissorTest(Tt),X){let ft=Nt.get(T.texture);k.framebufferTexture2D(k.FRAMEBUFFER,k.COLOR_ATTACHMENT0,k.TEXTURE_CUBE_MAP_POSITIVE_X+F,ft.__webglTexture,K)}else if(mt){let ft=F;for(let Mt=0;Mt<T.textures.length;Mt++){let Ct=Nt.get(T.textures[Mt]);k.framebufferTextureLayer(k.FRAMEBUFFER,k.COLOR_ATTACHMENT0+Mt,Ct.__webglTexture,K,ft)}}else if(T!==null&&K!==0){let ft=Nt.get(T.texture);k.framebufferTexture2D(k.FRAMEBUFFER,k.COLOR_ATTACHMENT0,k.TEXTURE_2D,ft.__webglTexture,K)}z=-1};function Nd(T){let F=Nt.get(T);return(F.__readFormat!==T.format||F.__readType!==T.type)&&(F.__readFormat=T.format,F.__readType=T.type,F.__formatReadable=Se.textureFormatReadable(T.format),F.__typeReadable=Se.textureTypeReadable(T.type)),F}this.readRenderTargetPixels=function(T,F,K,G,X,mt,wt,ft=0){if(!(T&&T.isWebGLRenderTarget)){Ot("WebGLRenderer.readRenderTargetPixels: renderTarget is not THREE.WebGLRenderTarget.");return}let Mt=Nt.get(T).__webglFramebuffer;if(T.isWebGLCubeRenderTarget&&wt!==void 0&&(Mt=Mt[wt],Array.isArray(Mt)&&(Mt=Mt[0])),Mt){_t.bindFramebuffer(k.FRAMEBUFFER,Mt);try{let Ct=T.textures[ft],Gt=Ct.format,te=Ct.type;T.textures.length>1&&k.readBuffer(k.COLOR_ATTACHMENT0+ft);let Et=Nd(Ct);if(Et.__formatReadable===!1){Ot("WebGLRenderer.readRenderTargetPixels: renderTarget is not in RGBA or implementation defined format.");return}if(Et.__typeReadable===!1){Ot("WebGLRenderer.readRenderTargetPixels: renderTarget is not in UnsignedByteType or implementation defined type.");return}F>=0&&F<=T.width-G&&K>=0&&K<=T.height-X&&k.readPixels(F,K,G,X,at.convert(Gt),at.convert(te),mt)}finally{let Ct=$!==null?Nt.get($).__webglFramebuffer:null;_t.bindFramebuffer(k.FRAMEBUFFER,Ct)}}},this.readRenderTargetPixelsAsync=async function(T,F,K,G,X,mt,wt,ft=0){if(!(T&&T.isWebGLRenderTarget))throw new Error("THREE.WebGLRenderer.readRenderTargetPixels: renderTarget is not THREE.WebGLRenderTarget.");let Mt=Nt.get(T).__webglFramebuffer;if(T.isWebGLCubeRenderTarget&&wt!==void 0&&(Mt=Mt[wt],Array.isArray(Mt)&&(Mt=Mt[0])),Mt)if(F>=0&&F<=T.width-G&&K>=0&&K<=T.height-X){_t.bindFramebuffer(k.FRAMEBUFFER,Mt);let Ct=T.textures[ft],Gt=Ct.format,te=Ct.type;T.textures.length>1&&k.readBuffer(k.COLOR_ATTACHMENT0+ft);let Et=Nd(Ct);if(Et.__formatReadable===!1)throw new Error("THREE.WebGLRenderer.readRenderTargetPixelsAsync: renderTarget is not in RGBA or implementation defined format.");if(Et.__typeReadable===!1)throw new Error("THREE.WebGLRenderer.readRenderTargetPixelsAsync: renderTarget is not in UnsignedByteType or implementation defined type.");let ee=k.createBuffer();k.bindBuffer(k.PIXEL_PACK_BUFFER,ee),k.bufferData(k.PIXEL_PACK_BUFFER,mt.byteLength,k.STREAM_READ),k.readPixels(F,K,G,X,at.convert(Gt),at.convert(te),0),k.bindBuffer(k.PIXEL_PACK_BUFFER,null);let De=$!==null?Nt.get($).__webglFramebuffer:null;_t.bindFramebuffer(k.FRAMEBUFFER,De);let ye=k.fenceSync(k.SYNC_GPU_COMMANDS_COMPLETE,0);return k.flush(),await Dp(k,ye,4),k.bindBuffer(k.PIXEL_PACK_BUFFER,ee),k.getBufferSubData(k.PIXEL_PACK_BUFFER,0,mt),k.bindBuffer(k.PIXEL_PACK_BUFFER,null),k.deleteBuffer(ee),k.deleteSync(ye),mt}else throw new Error("THREE.WebGLRenderer.readRenderTargetPixelsAsync: requested read bounds are out of range.")},this.copyFramebufferToTexture=function(T,F=null,K=0){let G=Math.pow(2,-K),X=Math.floor(T.image.width*G),mt=Math.floor(T.image.height*G),wt=F!==null?F.x:0,ft=F!==null?F.y:0;Ht.setTexture2D(T,0),k.copyTexSubImage2D(k.TEXTURE_2D,K,0,0,wt,ft,X,mt),_t.unbindTexture()},this.copyTextureToTexture=function(T,F,K=null,G=null,X=0,mt=0){let wt,ft,Mt,Ct,Gt,te,Et,ee,De,ye=T.isCompressedTexture?T.mipmaps[mt]:T.image;if(K!==null)wt=K.max.x-K.min.x,ft=K.max.y-K.min.y,Mt=K.isBox3?K.max.z-K.min.z:1,Ct=K.min.x,Gt=K.min.y,te=K.isBox3?K.min.z:0;else{let ne=Math.pow(2,-X);wt=Math.floor(ye.width*ne),ft=Math.floor(ye.height*ne),T.isDataArrayTexture?Mt=ye.depth:T.isData3DTexture?Mt=Math.floor(ye.depth*ne):Mt=1,Ct=0,Gt=0,te=0}G!==null?(Et=G.x,ee=G.y,De=G.z):(Et=0,ee=0,De=0);let ge=at.convert(F.format),tn=at.convert(F.type),At;F.isData3DTexture?(Ht.setTexture3D(F,0),At=k.TEXTURE_3D):F.isDataArrayTexture||F.isCompressedArrayTexture?(Ht.setTexture2DArray(F,0),At=k.TEXTURE_2D_ARRAY):(Ht.setTexture2D(F,0),At=k.TEXTURE_2D),_t.activeTexture(k.TEXTURE0),_t.pixelStorei(k.UNPACK_FLIP_Y_WEBGL,F.flipY),_t.pixelStorei(k.UNPACK_PREMULTIPLY_ALPHA_WEBGL,F.premultiplyAlpha),_t.pixelStorei(k.UNPACK_ALIGNMENT,F.unpackAlignment);let cn=_t.getParameter(k.UNPACK_ROW_LENGTH),se=_t.getParameter(k.UNPACK_IMAGE_HEIGHT),gs=_t.getParameter(k.UNPACK_SKIP_PIXELS),en=_t.getParameter(k.UNPACK_SKIP_ROWS),ha=_t.getParameter(k.UNPACK_SKIP_IMAGES);_t.pixelStorei(k.UNPACK_ROW_LENGTH,ye.width),_t.pixelStorei(k.UNPACK_IMAGE_HEIGHT,ye.height),_t.pixelStorei(k.UNPACK_SKIP_PIXELS,Ct),_t.pixelStorei(k.UNPACK_SKIP_ROWS,Gt),_t.pixelStorei(k.UNPACK_SKIP_IMAGES,te);let Ki=T.isDataArrayTexture||T.isData3DTexture,xs=F.isDataArrayTexture||F.isData3DTexture;if(T.isDepthTexture){let ne=Nt.get(T),Ze=Nt.get(F),Qn=Nt.get(ne.__renderTarget),we=Nt.get(Ze.__renderTarget);_t.bindFramebuffer(k.READ_FRAMEBUFFER,Qn.__webglFramebuffer),_t.bindFramebuffer(k.DRAW_FRAMEBUFFER,we.__webglFramebuffer);for(let Xe=0;Xe<Mt;Xe++)Ki&&(k.framebufferTextureLayer(k.READ_FRAMEBUFFER,k.COLOR_ATTACHMENT0,Nt.get(T).__webglTexture,X,te+Xe),k.framebufferTextureLayer(k.DRAW_FRAMEBUFFER,k.COLOR_ATTACHMENT0,Nt.get(F).__webglTexture,mt,De+Xe)),k.blitFramebuffer(Ct,Gt,Ct+wt,Gt+ft,Et,ee,Et+wt,ee+ft,k.DEPTH_BUFFER_BIT,k.NEAREST);_t.bindFramebuffer(k.READ_FRAMEBUFFER,null),_t.bindFramebuffer(k.DRAW_FRAMEBUFFER,null)}else if(X!==0||T.isRenderTargetTexture||Nt.has(T)){let ne=Nt.get(T),Ze=Nt.get(F);_t.bindFramebuffer(k.READ_FRAMEBUFFER,A),_t.bindFramebuffer(k.DRAW_FRAMEBUFFER,U);for(let Qn=0;Qn<Mt;Qn++)Ki?k.framebufferTextureLayer(k.READ_FRAMEBUFFER,k.COLOR_ATTACHMENT0,ne.__webglTexture,X,te+Qn):k.framebufferTexture2D(k.READ_FRAMEBUFFER,k.COLOR_ATTACHMENT0,k.TEXTURE_2D,ne.__webglTexture,X),xs?k.framebufferTextureLayer(k.DRAW_FRAMEBUFFER,k.COLOR_ATTACHMENT0,Ze.__webglTexture,mt,De+Qn):k.framebufferTexture2D(k.DRAW_FRAMEBUFFER,k.COLOR_ATTACHMENT0,k.TEXTURE_2D,Ze.__webglTexture,mt),X!==0?k.blitFramebuffer(Ct,Gt,Ct+wt,Gt+ft,Et,ee,Et+wt,ee+ft,k.COLOR_BUFFER_BIT,k.NEAREST):xs?k.copyTexSubImage3D(At,mt,Et,ee,De+Qn,Ct,Gt,wt,ft):k.copyTexSubImage2D(At,mt,Et,ee,Ct,Gt,wt,ft);_t.bindFramebuffer(k.READ_FRAMEBUFFER,null),_t.bindFramebuffer(k.DRAW_FRAMEBUFFER,null)}else xs?T.isDataTexture||T.isData3DTexture?k.texSubImage3D(At,mt,Et,ee,De,wt,ft,Mt,ge,tn,ye.data):F.isCompressedArrayTexture?k.compressedTexSubImage3D(At,mt,Et,ee,De,wt,ft,Mt,ge,ye.data):k.texSubImage3D(At,mt,Et,ee,De,wt,ft,Mt,ge,tn,ye):T.isDataTexture?k.texSubImage2D(k.TEXTURE_2D,mt,Et,ee,wt,ft,ge,tn,ye.data):T.isCompressedTexture?k.compressedTexSubImage2D(k.TEXTURE_2D,mt,Et,ee,ye.width,ye.height,ge,ye.data):k.texSubImage2D(k.TEXTURE_2D,mt,Et,ee,wt,ft,ge,tn,ye);_t.pixelStorei(k.UNPACK_ROW_LENGTH,cn),_t.pixelStorei(k.UNPACK_IMAGE_HEIGHT,se),_t.pixelStorei(k.UNPACK_SKIP_PIXELS,gs),_t.pixelStorei(k.UNPACK_SKIP_ROWS,en),_t.pixelStorei(k.UNPACK_SKIP_IMAGES,ha),mt===0&&F.generateMipmaps===!0&&F.mipmapsAutoUpdate===!0&&k.generateMipmap(At),_t.unbindTexture()},this.initRenderTarget=function(T){Nt.get(T).__webglFramebuffer===void 0&&Ht.setupRenderTarget(T)},this.initTexture=function(T){T.isCubeTexture?Ht.setTextureCube(T,0):T.isData3DTexture?Ht.setTexture3D(T,0):T.isDataArrayTexture||T.isCompressedArrayTexture?Ht.setTexture2DArray(T,0):Ht.setTexture2D(T,0),_t.unbindTexture()},this.resetState=function(){O=0,B=0,$=null,_t.reset(),ht.reset()},typeof __THREE_DEVTOOLS__<"u"&&__THREE_DEVTOOLS__.dispatchEvent(new CustomEvent("observe",{detail:this}))}get coordinateSystem(){return Yn}get outputColorSpace(){return this._outputColorSpace}set outputColorSpace(t){this._outputColorSpace=t;let e=this.getContext();e.drawingBufferColorSpace=Yt._getDrawingBufferColorSpace(t),e.unpackColorSpace=Yt._getUnpackColorSpace()}}});function Bu(i,t){if(t===cu)return console.warn("THREE.BufferGeometryUtils.toTrianglesDrawMode(): Geometry already defined as triangles."),i;if(t===Br||t===Ko){let e=i.getIndex();if(e===null){let r=[],o=i.getAttribute("position");if(o!==void 0){for(let a=0;a<o.count;a++)r.push(a);i.setIndex(r),e=i.getIndex()}else return console.error("THREE.BufferGeometryUtils.toTrianglesDrawMode(): Undefined position attribute. Processing not possible."),i}let n=e.count-2,s=[];if(t===Br)for(let r=1;r<=n;r++)s.push(e.getX(0)),s.push(e.getX(r)),s.push(e.getX(r+1));else for(let r=0;r<n;r++)r%2===0?(s.push(e.getX(r)),s.push(e.getX(r+1)),s.push(e.getX(r+2))):(s.push(e.getX(r+2)),s.push(e.getX(r+1)),s.push(e.getX(r)));return s.length/3!==n&&console.error("THREE.BufferGeometryUtils.toTrianglesDrawMode(): Unable to generate correct amount of triangles."),i.setIndex(s),i.clearGroups(),i}else return console.error("THREE.BufferGeometryUtils.toTrianglesDrawMode(): Unknown draw mode:",t),i}var xm=_s(()=>{Ml()});function _m(i){let t=new Map,e=new Map,n=i.clone();return ym(i,n,function(s,r){t.set(r,s),e.set(s,r)}),n.traverse(function(s){if(!s.isSkinnedMesh)return;let r=s,o=t.get(s),a=o.skeleton.bones;r.skeleton=o.skeleton.clone(),r.bindMatrix.copy(o.bindMatrix),r.skeleton.bones=a.map(function(c){return e.get(c)}),r.bind(r.skeleton,r.bindMatrix)}),n}function ym(i,t,e){e(i,t);for(let n=0;n<i.children.length;n++)ym(i.children[n],t.children[n],e)}var vm=_s(()=>{});function YM(){let i={};return{get:function(t){return i[t]},add:function(t,e){i[t]=e},remove:function(t){delete i[t]},removeAll:function(){i={}}}}function Ae(i,t,e){let n=i.json.materials[t];return n.extensions&&n.extensions[e]?n.extensions[e]:null}function $M(i){return i.DefaultMaterial===void 0&&(i.DefaultMaterial=new Ls({color:16777215,emissive:0,metalness:1,roughness:1,transparent:!1,depthTest:!0,side:Kn})),i.DefaultMaterial}function Hs(i,t,e){for(let n in e.extensions)i[n]===void 0&&(t.userData.gltfExtensions=t.userData.gltfExtensions||{},t.userData.gltfExtensions[n]=e.extensions[n])}function bi(i,t){t.extras!==void 0&&(typeof t.extras=="object"?Object.assign(i.userData,t.extras):console.warn("THREE.GLTFLoader: Ignoring primitive type .extras, "+t.extras))}function JM(i,t,e){let n=!1,s=!1,r=!1;for(let l=0,h=t.length;l<h;l++){let d=t[l];if(d.POSITION!==void 0&&(n=!0),d.NORMAL!==void 0&&(s=!0),d.COLOR_0!==void 0&&(r=!0),n&&s&&r)break}if(!n&&!s&&!r)return Promise.resolve(i);let o=[],a=[],c=[];for(let l=0,h=t.length;l<h;l++){let d=t[l];if(n){let u=d.POSITION!==void 0?e.getDependency("accessor",d.POSITION):i.attributes.position;o.push(u)}if(s){let u=d.NORMAL!==void 0?e.getDependency("accessor",d.NORMAL):i.attributes.normal;a.push(u)}if(r){let u=d.COLOR_0!==void 0?e.getDependency("accessor",d.COLOR_0):i.attributes.color;c.push(u)}}return Promise.all([Promise.all(o),Promise.all(a),Promise.all(c)]).then(function(l){let h=l[0],d=l[1],u=l[2];return n&&(i.morphAttributes.position=h),s&&(i.morphAttributes.normal=d),r&&(i.morphAttributes.color=u),i.morphTargetsRelative=!0,i})}function jM(i,t){if(i.updateMorphTargets(),t.weights!==void 0)for(let e=0,n=t.weights.length;e<n;e++)i.morphTargetInfluences[e]=t.weights[e];if(t.extras&&Array.isArray(t.extras.targetNames)){let e=t.extras.targetNames;if(i.morphTargetInfluences.length===e.length){i.morphTargetDictionary={};for(let n=0,s=e.length;n<s;n++)i.morphTargetDictionary[e[n]]=n}else console.warn("THREE.GLTFLoader: Invalid extras.targetNames length. Ignoring names.")}}function QM(i){let t,e=i.extensions&&i.extensions[Zt.KHR_DRACO_MESH_COMPRESSION];if(e?t="draco:"+e.bufferView+":"+e.indices+":"+Hu(e.attributes):t=i.indices+":"+Hu(i.attributes)+":"+i.mode,i.targets!==void 0)for(let n=0,s=i.targets.length;n<s;n++)t+=":"+Hu(i.targets[n]);return t}function Hu(i){let t="",e=Object.keys(i).sort();for(let n=0,s=e.length;n<s;n++)t+=e[n]+":"+i[e[n]]+";";return t}function dd(i){switch(i){case Int8Array:return 1/127;case Uint8Array:return 1/255;case Int16Array:return 1/32767;case Uint16Array:return 1/65535;default:throw new Error("THREE.GLTFLoader: Unsupported normalized accessor component type.")}}function tb(i){return i.search(/\.jpe?g($|\?)/i)>0||i.search(/^data\:image\/jpeg/)===0?"image/jpeg":i.search(/\.webp($|\?)/i)>0||i.search(/^data\:image\/webp/)===0?"image/webp":i.search(/\.ktx2($|\?)/i)>0||i.search(/^data\:image\/ktx2/)===0?"image/ktx2":"image/png"}function nb(i,t,e){let n=t.attributes,s=new xn;if(n.POSITION!==void 0){let a=e.json.accessors[n.POSITION],c=a.min,l=a.max;if(c!==void 0&&l!==void 0){if(s.set(new H(c[0],c[1],c[2]),new H(l[0],l[1],l[2])),a.normalized){let h=dd(Gr[a.componentType]);s.min.multiplyScalar(h),s.max.multiplyScalar(h)}}else{console.warn("THREE.GLTFLoader: Missing min/max properties for accessor POSITION.");return}}else return;let r=t.targets;if(r!==void 0){let a=new H,c=new H;for(let l=0,h=r.length;l<h;l++){let d=r[l];if(d.POSITION!==void 0){let u=e.json.accessors[d.POSITION],f=u.min,m=u.max;if(f!==void 0&&m!==void 0){if(c.setX(Math.max(Math.abs(f[0]),Math.abs(m[0]))),c.setY(Math.max(Math.abs(f[1]),Math.abs(m[1]))),c.setZ(Math.max(Math.abs(f[2]),Math.abs(m[2]))),u.normalized){let y=dd(Gr[u.componentType]);c.multiplyScalar(y)}a.max(c)}else console.warn("THREE.GLTFLoader: Missing min/max properties for accessor POSITION.")}}s.expandByVector(a)}i.boundingBox=s;let o=new En;s.getCenter(o.center),o.radius=s.min.distanceTo(s.max)/2,i.boundingSphere=o}function Tm(i,t,e){let n=t.attributes,s=[];function r(o,a){return e.getDependency("accessor",o).then(function(c){i.setAttribute(a,c)})}for(let o in n){let a=ud[o]||o.toLowerCase();a in i.attributes||s.push(r(n[o],a))}if(t.indices!==void 0&&!i.index){let o=e.getDependency("accessor",t.indices).then(function(a){i.setIndex(a)});s.push(o)}return Yt.workingColorSpace!==gn&&"COLOR_0"in n&&console.warn(`THREE.GLTFLoader: Converting vertex colors from "srgb-linear" to "${Yt.workingColorSpace}" not supported.`),bi(i,t),nb(i,t,e),Promise.all(s).then(function(){return t.targets!==void 0?JM(i,t.targets,e):i})}var bl,Zt,Gu,Vu,Wu,Xu,qu,Yu,Ku,Zu,$u,Ju,ju,Qu,td,ed,nd,id,sd,Sl,rd,wm,Qo,Mm,od,ad,cd,ld,Tl,KM,hd,jn,Gr,bm,Sm,ku,ud,ds,ZM,zu,eb,fd,Em=_s(()=>{Ml();xm();vm();bl=class extends xi{constructor(t){super(t),this.dracoLoader=null,this.ktx2Loader=null,this.meshoptDecoder=null,this.pluginCallbacks=[],this.register(function(e){return new Xu(e)}),this.register(function(e){return new qu(e)}),this.register(function(e){return new Yu(e)}),this.register(function(e){return new nd(e)}),this.register(function(e){return new id(e)}),this.register(function(e){return new sd(e)}),this.register(function(e){return new Zu(e)}),this.register(function(e){return new $u(e)}),this.register(function(e){return new Ju(e)}),this.register(function(e){return new ju(e)}),this.register(function(e){return new Wu(e)}),this.register(function(e){return new Qu(e)}),this.register(function(e){return new Ku(e)}),this.register(function(e){return new ed(e)}),this.register(function(e){return new td(e)}),this.register(function(e){return new Gu(e)}),this.register(function(e){return new Sl(e,Zt.EXT_MESHOPT_COMPRESSION)}),this.register(function(e){return new Sl(e,Zt.KHR_MESHOPT_COMPRESSION)}),this.register(function(e){return new rd(e)})}load(t,e,n,s){let r=this,o;if(this.resourcePath!=="")o=this.resourcePath;else if(this.path!==""){let l=Hi.extractUrlBase(t);o=Hi.resolveURL(l,this.path)}else o=Hi.extractUrlBase(t);this.manager.itemStart(t);let a=function(l){s?s(l):console.error(l),r.manager.itemError(t),r.manager.itemEnd(t)},c=new Cr(this.manager);c.setPriority(this.priority),c.setCache(this.cache),c.setPath(this.path),c.setResponseType("arraybuffer"),c.setRequestHeader(this.requestHeader),c.setWithCredentials(this.withCredentials),c.load(t,function(l){try{r.parse(l,o,function(h){e(h),r.manager.itemEnd(t)},a)}catch(h){a(h)}},n,a)}setDRACOLoader(t){return this.dracoLoader=t,this}setKTX2Loader(t){return this.ktx2Loader=t,this}setMeshoptDecoder(t){return this.meshoptDecoder=t,this}register(t){return this.pluginCallbacks.indexOf(t)===-1&&this.pluginCallbacks.push(t),this}unregister(t){return this.pluginCallbacks.indexOf(t)!==-1&&this.pluginCallbacks.splice(this.pluginCallbacks.indexOf(t),1),this}parse(t,e,n,s){let r,o={},a={},c=new TextDecoder;if(typeof t=="string")r=JSON.parse(t);else if(t instanceof ArrayBuffer)if(c.decode(new Uint8Array(t,0,4))===wm){try{o[Zt.KHR_BINARY_GLTF]=new od(t)}catch(d){s&&s(d);return}r=JSON.parse(o[Zt.KHR_BINARY_GLTF].content)}else r=JSON.parse(c.decode(t));else r=t;if(r.asset===void 0||r.asset.version[0]<2){s&&s(new Error("THREE.GLTFLoader: Unsupported asset. glTF versions >=2.0 are supported."));return}let l=new fd(r,{path:e||this.resourcePath||"",crossOrigin:this.crossOrigin,priority:this.priority,cache:this.cache,withCredentials:this.withCredentials,requestHeader:this.requestHeader,manager:this.manager,ktx2Loader:this.ktx2Loader,meshoptDecoder:this.meshoptDecoder});l.fileLoader.setRequestHeader(this.requestHeader);for(let h=0;h<this.pluginCallbacks.length;h++){let d=this.pluginCallbacks[h](l);d.name||console.error("THREE.GLTFLoader: Invalid plugin found: missing name"),a[d.name]=d,o[d.name]=!0}if(r.extensionsUsed)for(let h=0;h<r.extensionsUsed.length;++h){let d=r.extensionsUsed[h],u=r.extensionsRequired||[];switch(d){case Zt.KHR_MATERIALS_UNLIT:o[d]=new Vu;break;case Zt.KHR_DRACO_MESH_COMPRESSION:o[d]=new ad(r,this.dracoLoader);break;case Zt.KHR_TEXTURE_TRANSFORM:o[d]=new cd;break;case Zt.KHR_MESH_QUANTIZATION:o[d]=new ld;break;default:u.indexOf(d)>=0&&a[d]===void 0&&console.warn('THREE.GLTFLoader: Unknown extension "'+d+'".')}}l.setExtensions(o),l.setPlugins(a),l.parse(n,s)}parseAsync(t,e){let n=this;return new Promise(function(s,r){n.parse(t,e,s,r)})}};Zt={KHR_BINARY_GLTF:"KHR_binary_glTF",KHR_DRACO_MESH_COMPRESSION:"KHR_draco_mesh_compression",KHR_LIGHTS_PUNCTUAL:"KHR_lights_punctual",KHR_MATERIALS_CLEARCOAT:"KHR_materials_clearcoat",KHR_MATERIALS_DIFFUSE_ROUGHNESS:"KHR_materials_diffuse_roughness",KHR_MATERIALS_DISPERSION:"KHR_materials_dispersion",KHR_MATERIALS_IOR:"KHR_materials_ior",KHR_MATERIALS_SHEEN:"KHR_materials_sheen",KHR_MATERIALS_SPECULAR:"KHR_materials_specular",KHR_MATERIALS_TRANSMISSION:"KHR_materials_transmission",KHR_MATERIALS_IRIDESCENCE:"KHR_materials_iridescence",KHR_MATERIALS_ANISOTROPY:"KHR_materials_anisotropy",KHR_MATERIALS_UNLIT:"KHR_materials_unlit",KHR_MATERIALS_VOLUME:"KHR_materials_volume",KHR_TEXTURE_BASISU:"KHR_texture_basisu",KHR_TEXTURE_TRANSFORM:"KHR_texture_transform",KHR_MESH_QUANTIZATION:"KHR_mesh_quantization",KHR_MATERIALS_EMISSIVE_STRENGTH:"KHR_materials_emissive_strength",EXT_MATERIALS_BUMP:"EXT_materials_bump",EXT_TEXTURE_WEBP:"EXT_texture_webp",EXT_TEXTURE_AVIF:"EXT_texture_avif",EXT_MESHOPT_COMPRESSION:"EXT_meshopt_compression",KHR_MESHOPT_COMPRESSION:"KHR_meshopt_compression",EXT_MESH_GPU_INSTANCING:"EXT_mesh_gpu_instancing"},Gu=class{constructor(t){this.parser=t,this.name=Zt.KHR_LIGHTS_PUNCTUAL,this.cache={refs:{},uses:{}}}_markDefs(){let t=this.parser,e=this.parser.json.nodes||[];for(let n=0,s=e.length;n<s;n++){let r=e[n];r.extensions&&r.extensions[this.name]&&r.extensions[this.name].light!==void 0&&t._addNodeRef(this.cache,r.extensions[this.name].light)}}_loadLight(t){let e=this.parser,n="light:"+t,s=e.cache.get(n);if(s)return s;let r=e.json,c=((r.extensions&&r.extensions[this.name]||{}).lights||[])[t],l,h=new Ft(16777215);c.color!==void 0&&h.setRGB(c.color[0],c.color[1],c.color[2],gn);let d=c.range!==void 0?c.range:0;switch(c.type){case"directional":l=new hs(h),l.target.position.set(0,0,-1),l.add(l.target);break;case"point":l=new Bo(h),l.distance=d;break;case"spot":l=new Oo(h),l.distance=d,c.spot=c.spot||{},c.spot.innerConeAngle=c.spot.innerConeAngle!==void 0?c.spot.innerConeAngle:0,c.spot.outerConeAngle=c.spot.outerConeAngle!==void 0?c.spot.outerConeAngle:Math.PI/4,l.angle=c.spot.outerConeAngle,l.penumbra=1-c.spot.innerConeAngle/c.spot.outerConeAngle,l.target.position.set(0,0,-1),l.add(l.target);break;default:throw new Error("THREE.GLTFLoader: Unexpected light type: "+c.type)}return l.position.set(0,0,0),bi(l,c),c.intensity!==void 0&&(l.intensity=c.intensity),l.name=e.createUniqueName(c.name||"light_"+t),s=Promise.resolve(l),e.cache.add(n,s),s}getDependency(t,e){if(t==="light")return this._loadLight(e)}createNodeAttachment(t){let e=this,n=this.parser,r=n.json.nodes[t],a=(r.extensions&&r.extensions[this.name]||{}).light;return a===void 0?null:this._loadLight(a).then(function(c){return n._getNodeRef(e.cache,a,c)})}},Vu=class{constructor(){this.name=Zt.KHR_MATERIALS_UNLIT}getMaterialType(){return pi}extendParams(t,e,n){let s=[];t.color=new Ft(1,1,1),t.opacity=1;let r=e.pbrMetallicRoughness;if(r){if(Array.isArray(r.baseColorFactor)){let o=r.baseColorFactor;t.color.setRGB(o[0],o[1],o[2],gn),t.opacity=o[3]}r.baseColorTexture!==void 0&&s.push(n.assignTexture(t,"map",r.baseColorTexture,Pe))}return Promise.all(s)}},Wu=class{constructor(t){this.parser=t,this.name=Zt.KHR_MATERIALS_EMISSIVE_STRENGTH}extendMaterialParams(t,e){let n=Ae(this.parser,t,this.name);return n===null||n.emissiveStrength!==void 0&&(e.emissiveIntensity=n.emissiveStrength),Promise.resolve()}},Xu=class{constructor(t){this.parser=t,this.name=Zt.KHR_MATERIALS_CLEARCOAT}getMaterialType(t){return Ae(this.parser,t,this.name)!==null?yn:null}extendMaterialParams(t,e){let n=Ae(this.parser,t,this.name);if(n===null)return Promise.resolve();let s=[];if(n.clearcoatFactor!==void 0&&(e.clearcoat=n.clearcoatFactor),n.clearcoatTexture!==void 0&&s.push(this.parser.assignTexture(e,"clearcoatMap",n.clearcoatTexture)),n.clearcoatRoughnessFactor!==void 0&&(e.clearcoatRoughness=n.clearcoatRoughnessFactor),n.clearcoatRoughnessTexture!==void 0&&s.push(this.parser.assignTexture(e,"clearcoatRoughnessMap",n.clearcoatRoughnessTexture)),n.clearcoatNormalTexture!==void 0&&(s.push(this.parser.assignTexture(e,"clearcoatNormalMap",n.clearcoatNormalTexture)),n.clearcoatNormalTexture.scale!==void 0)){let r=n.clearcoatNormalTexture.scale;e.clearcoatNormalScale=new Kt(r,r)}return Promise.all(s)}},qu=class{constructor(t){this.parser=t,this.name=Zt.KHR_MATERIALS_DIFFUSE_ROUGHNESS}getMaterialType(t){return Ae(this.parser,t,this.name)!==null?yn:null}extendMaterialParams(t,e){let n=Ae(this.parser,t,this.name);if(n===null)return Promise.resolve();let s=[];return e.diffuseRoughness=n.diffuseRoughnessFactor!==void 0?n.diffuseRoughnessFactor:0,n.diffuseRoughnessTexture!==void 0&&s.push(this.parser.assignTexture(e,"diffuseRoughnessMap",n.diffuseRoughnessTexture)),Promise.all(s)}},Yu=class{constructor(t){this.parser=t,this.name=Zt.KHR_MATERIALS_DISPERSION}getMaterialType(t){return Ae(this.parser,t,this.name)!==null?yn:null}extendMaterialParams(t,e){let n=Ae(this.parser,t,this.name);return n===null||(e.dispersion=n.dispersion!==void 0?n.dispersion:0),Promise.resolve()}},Ku=class{constructor(t){this.parser=t,this.name=Zt.KHR_MATERIALS_IRIDESCENCE}getMaterialType(t){return Ae(this.parser,t,this.name)!==null?yn:null}extendMaterialParams(t,e){let n=Ae(this.parser,t,this.name);if(n===null)return Promise.resolve();let s=[];return n.iridescenceFactor!==void 0&&(e.iridescence=n.iridescenceFactor),n.iridescenceTexture!==void 0&&s.push(this.parser.assignTexture(e,"iridescenceMap",n.iridescenceTexture)),n.iridescenceIor!==void 0&&(e.iridescenceIOR=n.iridescenceIor),n.iridescenceThicknessMinimum!==void 0&&(e.iridescenceThicknessMinimum=n.iridescenceThicknessMinimum),n.iridescenceThicknessMaximum!==void 0&&(e.iridescenceThicknessMaximum=n.iridescenceThicknessMaximum),n.iridescenceThicknessTexture!==void 0&&s.push(this.parser.assignTexture(e,"iridescenceThicknessMap",n.iridescenceThicknessTexture)),Promise.all(s)}},Zu=class{constructor(t){this.parser=t,this.name=Zt.KHR_MATERIALS_SHEEN}getMaterialType(t){return Ae(this.parser,t,this.name)!==null?yn:null}extendMaterialParams(t,e){let n=Ae(this.parser,t,this.name);if(n===null)return Promise.resolve();let s=[];if(e.sheenColor=new Ft(0,0,0),e.sheenRoughness=0,e.sheen=1,n.sheenColorFactor!==void 0){let r=n.sheenColorFactor;e.sheenColor.setRGB(r[0],r[1],r[2],gn)}return n.sheenRoughnessFactor!==void 0&&(e.sheenRoughness=n.sheenRoughnessFactor),n.sheenColorTexture!==void 0&&s.push(this.parser.assignTexture(e,"sheenColorMap",n.sheenColorTexture,Pe)),n.sheenRoughnessTexture!==void 0&&s.push(this.parser.assignTexture(e,"sheenRoughnessMap",n.sheenRoughnessTexture)),Promise.all(s)}},$u=class{constructor(t){this.parser=t,this.name=Zt.KHR_MATERIALS_TRANSMISSION}getMaterialType(t){return Ae(this.parser,t,this.name)!==null?yn:null}extendMaterialParams(t,e){let n=Ae(this.parser,t,this.name);if(n===null)return Promise.resolve();let s=[];return n.transmissionFactor!==void 0&&(e.transmission=n.transmissionFactor),n.transmissionTexture!==void 0&&s.push(this.parser.assignTexture(e,"transmissionMap",n.transmissionTexture)),Promise.all(s)}},Ju=class{constructor(t){this.parser=t,this.name=Zt.KHR_MATERIALS_VOLUME}getMaterialType(t){return Ae(this.parser,t,this.name)!==null?yn:null}extendMaterialParams(t,e){let n=Ae(this.parser,t,this.name);if(n===null)return Promise.resolve();let s=[];e.thickness=n.thicknessFactor!==void 0?n.thicknessFactor:0,n.thicknessTexture!==void 0&&s.push(this.parser.assignTexture(e,"thicknessMap",n.thicknessTexture)),e.attenuationDistance=n.attenuationDistance||1/0;let r=n.attenuationColor||[1,1,1];return e.attenuationColor=new Ft().setRGB(r[0],r[1],r[2],gn),Promise.all(s)}},ju=class{constructor(t){this.parser=t,this.name=Zt.KHR_MATERIALS_IOR}getMaterialType(t){return Ae(this.parser,t,this.name)!==null?yn:null}extendMaterialParams(t,e){let n=Ae(this.parser,t,this.name);return n===null||(e.ior=n.ior!==void 0?n.ior:1.5,e.ior===0&&(e.ior=1e3)),Promise.resolve()}},Qu=class{constructor(t){this.parser=t,this.name=Zt.KHR_MATERIALS_SPECULAR}getMaterialType(t){return Ae(this.parser,t,this.name)!==null?yn:null}extendMaterialParams(t,e){let n=Ae(this.parser,t,this.name);if(n===null)return Promise.resolve();let s=[];e.specularIntensity=n.specularFactor!==void 0?n.specularFactor:1,n.specularTexture!==void 0&&s.push(this.parser.assignTexture(e,"specularIntensityMap",n.specularTexture));let r=n.specularColorFactor||[1,1,1];return e.specularColor=new Ft().setRGB(r[0],r[1],r[2],gn),n.specularColorTexture!==void 0&&s.push(this.parser.assignTexture(e,"specularColorMap",n.specularColorTexture,Pe)),Promise.all(s)}},td=class{constructor(t){this.parser=t,this.name=Zt.EXT_MATERIALS_BUMP}getMaterialType(t){return Ae(this.parser,t,this.name)!==null?yn:null}extendMaterialParams(t,e){let n=Ae(this.parser,t,this.name);if(n===null)return Promise.resolve();let s=[];return e.bumpScale=n.bumpFactor!==void 0?n.bumpFactor:1,n.bumpTexture!==void 0&&s.push(this.parser.assignTexture(e,"bumpMap",n.bumpTexture)),Promise.all(s)}},ed=class{constructor(t){this.parser=t,this.name=Zt.KHR_MATERIALS_ANISOTROPY}getMaterialType(t){return Ae(this.parser,t,this.name)!==null?yn:null}extendMaterialParams(t,e){let n=Ae(this.parser,t,this.name);if(n===null)return Promise.resolve();let s=[];return n.anisotropyStrength!==void 0&&(e.anisotropy=n.anisotropyStrength),n.anisotropyRotation!==void 0&&(e.anisotropyRotation=n.anisotropyRotation),n.anisotropyTexture!==void 0&&s.push(this.parser.assignTexture(e,"anisotropyMap",n.anisotropyTexture)),Promise.all(s)}},nd=class{constructor(t){this.parser=t,this.name=Zt.KHR_TEXTURE_BASISU}loadTexture(t){let e=this.parser,n=e.json,s=n.textures[t];if(!s.extensions||!s.extensions[this.name])return null;let r=s.extensions[this.name],o=e.options.ktx2Loader;if(!o){if(n.extensionsRequired&&n.extensionsRequired.indexOf(this.name)>=0)throw new Error("THREE.GLTFLoader: setKTX2Loader must be called before loading KTX2 textures");return null}return e.loadTextureImage(t,r.source,o)}},id=class{constructor(t){this.parser=t,this.name=Zt.EXT_TEXTURE_WEBP}loadTexture(t){let e=this.name,n=this.parser,s=n.json,r=s.textures[t];if(!r.extensions||!r.extensions[e])return null;let o=r.extensions[e],a=s.images[o.source],c=n.textureLoader;if(a.uri){let l=n.options.manager.getHandler(a.uri);l!==null&&(c=l)}return n.loadTextureImage(t,o.source,c)}},sd=class{constructor(t){this.parser=t,this.name=Zt.EXT_TEXTURE_AVIF}loadTexture(t){let e=this.name,n=this.parser,s=n.json,r=s.textures[t];if(!r.extensions||!r.extensions[e])return null;let o=r.extensions[e],a=s.images[o.source],c=n.textureLoader;if(a.uri){let l=n.options.manager.getHandler(a.uri);l!==null&&(c=l)}return n.loadTextureImage(t,o.source,c)}},Sl=class{constructor(t,e){this.name=e,this.parser=t}loadBufferView(t){let e=this.parser.json,n=e.bufferViews[t];if(n.extensions&&n.extensions[this.name]){let s=n.extensions[this.name],r=this.parser.getDependency("buffer",s.buffer),o=this.parser.options.meshoptDecoder;if(!o||!o.supported){if(e.extensionsRequired&&e.extensionsRequired.indexOf(this.name)>=0)throw new Error("THREE.GLTFLoader: setMeshoptDecoder must be called before loading compressed files");return null}return r.then(function(a){let c=s.byteOffset||0,l=s.byteLength||0,h=s.count,d=s.byteStride,u=new Uint8Array(a,c,l);return o.decodeGltfBufferAsync?o.decodeGltfBufferAsync(h,d,u,s.mode,s.filter).then(function(f){return f.buffer}):o.ready.then(function(){let f=new ArrayBuffer(h*d);return o.decodeGltfBuffer(new Uint8Array(f),h,d,u,s.mode,s.filter),f})})}else return null}},rd=class{constructor(t){this.name=Zt.EXT_MESH_GPU_INSTANCING,this.parser=t}createNodeMesh(t){let e=this.parser.json,n=e.nodes[t];if(!n.extensions||!n.extensions[this.name]||n.mesh===void 0)return null;let s=e.meshes[n.mesh];for(let l of s.primitives)if(l.mode!==jn.TRIANGLES&&l.mode!==jn.TRIANGLE_STRIP&&l.mode!==jn.TRIANGLE_FAN&&l.mode!==void 0)return null;let o=n.extensions[this.name].attributes,a=[],c={};for(let l in o)a.push(this.parser.getDependency("accessor",o[l]).then(h=>(c[l]=h,c[l])));return a.length<1?null:(a.push(this.parser.createNodeMesh(t)),Promise.all(a).then(l=>{let h=l.pop(),d=h.isGroup?h.children:[h],u=l[0].count,f=[];for(let m of d){let y=new Bt,p=new H,g=new Un,x=new H(1,1,1),M=new So(m.geometry,m.material,u);for(let E=0;E<u;E++)c.TRANSLATION&&p.fromBufferAttribute(c.TRANSLATION,E),c.ROTATION&&g.fromBufferAttribute(c.ROTATION,E),c.SCALE&&x.fromBufferAttribute(c.SCALE,E),M.setMatrixAt(E,y.compose(p,g,x));let v=null;for(let E in c)if(E==="_COLOR_0"){let w=c[E];M.instanceColor=new Fi(w.array,w.itemSize,w.normalized)}else if(E!=="TRANSLATION"&&E!=="ROTATION"&&E!=="SCALE"){if(v===null){let _=M.geometry;v=new An,v.name=_.name;for(let b in _.attributes)v.setAttribute(b,_.attributes[b]);for(let b in _.morphAttributes)v.morphAttributes[b]=_.morphAttributes[b];_.index!==null&&v.setIndex(_.index),v.morphTargetsRelative=_.morphTargetsRelative;for(let b of _.groups)v.addGroup(b.start,b.count,b.materialIndex);_.boundingBox!==null&&(v.boundingBox=_.boundingBox.clone()),_.boundingSphere!==null&&(v.boundingSphere=_.boundingSphere.clone()),v.drawRange.start=_.drawRange.start,v.drawRange.count=_.drawRange.count,v.userData=Object.assign({},_.userData),M.geometry=v}let w=c[E];v.setAttribute(E,new Fi(w.array,w.itemSize,w.normalized))}Te.prototype.copy.call(M,m),this.parser.assignFinalMaterial(M),f.push(M)}return h.isGroup?(h.clear(),h.add(...f),h):f[0]}))}},wm="glTF",Qo=12,Mm={JSON:1313821514,BIN:5130562},od=class{constructor(t){this.name=Zt.KHR_BINARY_GLTF,this.content=null,this.body=null;let e=new DataView(t,0,Qo),n=new TextDecoder;if(this.header={magic:n.decode(new Uint8Array(t.slice(0,4))),version:e.getUint32(4,!0),length:e.getUint32(8,!0)},this.header.magic!==wm)throw new Error("THREE.GLTFLoader: Unsupported glTF-Binary header.");if(this.header.version<2)throw new Error("THREE.GLTFLoader: Legacy binary file detected.");let s=this.header.length-Qo,r=new DataView(t,Qo),o=0;for(;o<s;){let a=r.getUint32(o,!0);o+=4;let c=r.getUint32(o,!0);if(o+=4,c===Mm.JSON){let l=new Uint8Array(t,Qo+o,a);this.content=n.decode(l)}else if(c===Mm.BIN){let l=Qo+o;this.body=t.slice(l,l+a)}o+=a}if(this.content===null)throw new Error("THREE.GLTFLoader: JSON content not found.")}},ad=class{constructor(t,e){if(!e)throw new Error("THREE.GLTFLoader: No DRACOLoader instance provided.");this.name=Zt.KHR_DRACO_MESH_COMPRESSION,this.json=t,this.dracoLoader=e,this.dracoLoader.preload()}decodePrimitive(t,e){let n=this.json,s=this.dracoLoader,r=t.extensions[this.name].bufferView,o=t.extensions[this.name].attributes,a={},c={},l={};for(let h in o){let d=ud[h]||h.toLowerCase();a[d]=o[h]}for(let h in t.attributes){let d=ud[h]||h.toLowerCase();if(o[h]!==void 0){let u=n.accessors[t.attributes[h]],f=Gr[u.componentType];l[d]=f.name,c[d]=u.normalized===!0}}return e.getDependency("bufferView",r).then(function(h){return new Promise(function(d,u){s.decodeDracoFile(h,function(f){for(let m in f.attributes){let y=f.attributes[m],p=c[m];p!==void 0&&(y.normalized=p)}d(f)},a,l,gn,u)})})}},cd=class{constructor(){this.name=Zt.KHR_TEXTURE_TRANSFORM}extendTexture(t,e){if((e.texCoord===void 0||e.texCoord===t.channel)&&e.offset===void 0&&e.rotation===void 0&&e.scale===void 0)return t;if(t=t.clone(),e.texCoord!==void 0&&(t.channel=e.texCoord),e.offset!==void 0&&t.offset.fromArray(e.offset),e.rotation!==void 0&&(t.rotation=e.rotation),e.scale!==void 0&&t.repeat.fromArray(e.scale),e.rotation!==void 0){let n=Math.cos(t.rotation),s=Math.sin(t.rotation);t.matrix.set(t.repeat.x*n,t.repeat.y*s,t.offset.x,-t.repeat.x*s,t.repeat.y*n,t.offset.y,0,0,1),t.matrixAutoUpdate=!1}return t.needsUpdate=!0,t}},ld=class{constructor(){this.name=Zt.KHR_MESH_QUANTIZATION}},Tl=class extends gi{constructor(t,e,n,s){super(t,e,n,s)}copySampleValue_(t){let e=this.resultBuffer,n=this.sampleValues,s=this.valueSize,r=t*s*3+s;for(let o=0;o!==s;o++)e[o]=n[r+o];return e}interpolate_(t,e,n,s){let r=this.resultBuffer,o=this.sampleValues,a=this.valueSize,c=a*2,l=a*3,h=s-e,d=(n-e)/h,u=d*d,f=u*d,m=t*l,y=m-l,p=-2*f+3*u,g=f-u,x=1-p,M=g-u+d;for(let v=0;v!==a;v++){let E=o[y+v+a],w=o[y+v+c]*h,_=o[m+v+a],b=o[m+v]*h;r[v]=x*E+M*w+p*_+g*b}return r}},KM=new Un,hd=class extends Tl{interpolate_(t,e,n,s){let r=super.interpolate_(t,e,n,s);return KM.fromArray(r).normalize().toArray(r),r}},jn={FLOAT:5126,FLOAT_MAT3:35675,FLOAT_MAT4:35676,FLOAT_VEC2:35664,FLOAT_VEC3:35665,FLOAT_VEC4:35666,LINEAR:9729,REPEAT:10497,SAMPLER_2D:35678,POINTS:0,LINES:1,LINE_LOOP:2,LINE_STRIP:3,TRIANGLES:4,TRIANGLE_STRIP:5,TRIANGLE_FAN:6,UNSIGNED_BYTE:5121,UNSIGNED_SHORT:5123},Gr={5120:Int8Array,5121:Uint8Array,5122:Int16Array,5123:Uint16Array,5125:Uint32Array,5126:Float32Array},bm={9728:Le,9729:ke,9984:Cc,9985:Ur,9986:Bs,9987:$n},Sm={33071:qn,33648:gr,10497:as},ku={SCALAR:1,VEC2:2,VEC3:3,VEC4:4,MAT2:4,MAT3:9,MAT4:16},ud={POSITION:"position",NORMAL:"normal",TANGENT:"tangent",TEXCOORD_0:"uv",TEXCOORD_1:"uv1",TEXCOORD_2:"uv2",TEXCOORD_3:"uv3",COLOR_0:"color",WEIGHTS_0:"skinWeight",JOINTS_0:"skinIndex"},ds={scale:"scale",translation:"position",rotation:"quaternion",weights:"morphTargetInfluences"},ZM={CUBICSPLINE:void 0,LINEAR:Rs,STEP:As},zu={OPAQUE:"OPAQUE",MASK:"MASK",BLEND:"BLEND"};eb=new Bt,fd=class{constructor(t={},e={}){this.json=t,this.extensions={},this.plugins={},this.options=e,this.cache=new YM,this.associations=new Map,this.primitiveCache={},this.nodeCache={},this.meshCache={refs:{},uses:{}},this.cameraCache={refs:{},uses:{}},this.lightCache={refs:{},uses:{}},this.sourceCache={},this.textureCache={},this.nodeNamesUsed={};let n=!1,s=-1,r=!1,o=-1;if(typeof navigator<"u"&&typeof navigator.userAgent<"u"){let a=navigator.userAgent;n=/^((?!chrome|android).)*safari/i.test(a)===!0;let c=a.match(/Version\/(\d+)/);s=n&&c?parseInt(c[1],10):-1,r=a.indexOf("Firefox")>-1,o=r?a.match(/Firefox\/([0-9]+)\./)[1]:-1}typeof createImageBitmap>"u"||n&&s<17||r&&o<98?(this.textureLoader=new No(this.options.manager),this.textureLoader.setPriority(this.options.priority),this.textureLoader.setCache(this.options.cache)):(this.textureLoader=new ko(this.options.manager),this.textureLoader.setPriority(this.options.priority),this.textureLoader.setCache(this.options.cache)),this.textureLoader.setCrossOrigin(this.options.crossOrigin),this.textureLoader.setWithCredentials(this.options.withCredentials),this.textureLoader.setRequestHeader(this.options.requestHeader),this.fileLoader=new Cr(this.options.manager),this.fileLoader.setPriority(this.options.priority),this.fileLoader.setCache(this.options.cache),this.fileLoader.setResponseType("arraybuffer"),(this.options.withCredentials||this.options.crossOrigin==="use-credentials")&&this.fileLoader.setWithCredentials(!0)}setExtensions(t){this.extensions=t}setPlugins(t){this.plugins=t}parse(t,e){let n=this,s=this.json,r=this.extensions;this.cache.removeAll(),this.nodeCache={},this._invokeAll(function(o){return o._markDefs&&o._markDefs()}),Promise.all(this._invokeAll(function(o){return o.beforeRoot&&o.beforeRoot()})).then(function(){return Promise.all([n.getDependencies("scene"),n.getDependencies("animation"),n.getDependencies("camera")])}).then(function(o){let a={scene:o[0][s.scene||0],scenes:o[0],animations:o[1],cameras:o[2],asset:s.asset,parser:n,userData:{}};return Hs(r,a,s),bi(a,s),Promise.all(n._invokeAll(function(c){return c.afterRoot&&c.afterRoot(a)})).then(function(){for(let c of a.scenes)c.updateMatrixWorld();t(a)})}).catch(e)}_markDefs(){let t=this.json.nodes||[],e=this.json.skins||[],n=this.json.meshes||[];for(let s=0,r=e.length;s<r;s++){let o=e[s].joints;for(let a=0,c=o.length;a<c;a++)t[o[a]].isBone=!0}for(let s=0,r=t.length;s<r;s++){let o=t[s];o.mesh!==void 0&&(this._addNodeRef(this.meshCache,o.mesh),o.skin!==void 0&&(n[o.mesh].isSkinnedMesh=!0)),o.camera!==void 0&&this._addNodeRef(this.cameraCache,o.camera)}}_addNodeRef(t,e){e!==void 0&&(t.refs[e]===void 0&&(t.refs[e]=t.uses[e]=0),t.refs[e]++)}_getNodeRef(t,e,n){if(t.refs[e]<=1)return n;let s=n.clone(),r=(o,a)=>{let c=this.associations.get(o);c!=null&&this.associations.set(a,c);for(let[l,h]of o.children.entries())r(h,a.children[l])};return r(n,s),s.name+="_instance_"+t.uses[e]++,s}_invokeOne(t){let e=Object.values(this.plugins);e.push(this);for(let n=0;n<e.length;n++){let s=t(e[n]);if(s)return s}return null}_invokeAll(t){let e=Object.values(this.plugins);e.unshift(this);let n=[];for(let s=0;s<e.length;s++){let r=t(e[s]);r&&n.push(r)}return n}getDependency(t,e){let n=t+":"+e,s=this.cache.get(n);if(!s){switch(t){case"scene":s=this.loadScene(e);break;case"node":s=this._invokeOne(function(r){return r.loadNode&&r.loadNode(e)});break;case"mesh":s=this._invokeOne(function(r){return r.loadMesh&&r.loadMesh(e)});break;case"accessor":s=this.loadAccessor(e);break;case"bufferView":s=this._invokeOne(function(r){return r.loadBufferView&&r.loadBufferView(e)});break;case"buffer":s=this.loadBuffer(e);break;case"material":s=this._invokeOne(function(r){return r.loadMaterial&&r.loadMaterial(e)});break;case"texture":s=this._invokeOne(function(r){return r.loadTexture&&r.loadTexture(e)});break;case"skin":s=this.loadSkin(e);break;case"animation":s=this._invokeOne(function(r){return r.loadAnimation&&r.loadAnimation(e)});break;case"camera":s=this.loadCamera(e);break;default:if(s=this._invokeOne(function(r){return r!=this&&r.getDependency&&r.getDependency(t,e)}),!s)throw new Error("Unknown type: "+t);break}this.cache.add(n,s)}return s}getDependencies(t){let e=this.cache.get(t);if(!e){let n=this,s=this.json[t+(t==="mesh"?"es":"s")]||[];e=Promise.all(s.map(function(r,o){return n.getDependency(t,o)})),this.cache.add(t,e)}return e}loadBuffer(t){let e=this.json.buffers[t],n=this.fileLoader;if(e.type&&e.type!=="arraybuffer")throw new Error("THREE.GLTFLoader: "+e.type+" buffer type is not supported.");if(e.uri===void 0&&t===0)return Promise.resolve(this.extensions[Zt.KHR_BINARY_GLTF].body);let s=this.options;return new Promise(function(r,o){n.load(Hi.resolveURL(e.uri,s.path),r,void 0,function(){o(new Error('THREE.GLTFLoader: Failed to load buffer "'+e.uri+'".'))})})}loadBufferView(t){let e=this.json.bufferViews[t];return this.getDependency("buffer",e.buffer).then(function(n){let s=e.byteLength||0,r=e.byteOffset||0;return n.slice(r,r+s)})}loadAccessor(t){let e=this,n=this.json,s=this.json.accessors[t];if(s.bufferView===void 0&&s.sparse===void 0){let o=ku[s.type],a=Gr[s.componentType],c=s.normalized===!0,l=new a(s.count*o);return Promise.resolve(new Qe(l,o,c))}let r=[];return s.bufferView!==void 0?r.push(this.getDependency("bufferView",s.bufferView)):r.push(null),s.sparse!==void 0&&(r.push(this.getDependency("bufferView",s.sparse.indices.bufferView)),r.push(this.getDependency("bufferView",s.sparse.values.bufferView))),Promise.all(r).then(function(o){let a=o[0],c=ku[s.type],l=Gr[s.componentType],h=l.BYTES_PER_ELEMENT,d=h*c,u=s.byteOffset||0,f=s.bufferView!==void 0?n.bufferViews[s.bufferView].byteStride:void 0,m=s.normalized===!0,y,p;if(f&&f!==d){let g=Math.floor(u/f),x="InterleavedBuffer:"+s.bufferView+":"+s.componentType+":"+g+":"+s.count,M=e.cache.get(x);M||(y=new l(a,g*f,s.count*f/h),M=new br(y,f/h),e.cache.add(x,M)),p=new Sr(M,c,u%f/h,m)}else a===null?y=new l(s.count*c):y=new l(a,u,s.count*c),p=new Qe(y,c,m);if(s.sparse!==void 0){let g=ku.SCALAR,x=Gr[s.sparse.indices.componentType],M=s.sparse.indices.byteOffset||0,v=s.sparse.values.byteOffset||0,E=new x(o[1],M,s.sparse.count*g),w=new l(o[2],v,s.sparse.count*c);a!==null&&(p=new Qe(p.array.slice(),p.itemSize,p.normalized)),p.normalized=!1;for(let _=0,b=E.length;_<b;_++){let P=E[_];if(p.setX(P,w[_*c]),c>=2&&p.setY(P,w[_*c+1]),c>=3&&p.setZ(P,w[_*c+2]),c>=4&&p.setW(P,w[_*c+3]),c>=5)throw new Error("THREE.GLTFLoader: Unsupported itemSize in sparse BufferAttribute.")}p.normalized=m}return p})}loadTexture(t){let e=this.json,n=this.options,r=e.textures[t].source,o=e.images[r],a=this.textureLoader;if(o.uri){let c=n.manager.getHandler(o.uri);c!==null&&(a=c)}return this.loadTextureImage(t,r,a)}loadTextureImage(t,e,n){let s=this,r=this.json,o=r.textures[t],a=r.images[e],c=(a.uri||a.bufferView)+":"+o.sampler;if(this.textureCache[c])return this.textureCache[c];let l=this.loadImageSource(e,n).then(function(h){h.flipY=!1,h.name=o.name||a.name||"",h.name===""&&typeof a.uri=="string"&&a.uri.startsWith("data:image/")===!1&&(h.name=a.uri);let u=(r.samplers||{})[o.sampler]||{};return h.magFilter=bm[u.magFilter]||ke,h.minFilter=bm[u.minFilter]||$n,h.wrapS=Sm[u.wrapS]||as,h.wrapT=Sm[u.wrapT]||as,h.generateMipmaps=!h.isCompressedTexture&&h.minFilter!==Le&&h.minFilter!==ke,s.associations.set(h,{textures:t}),h}).catch(function(){return null});return this.textureCache[c]=l,l}loadImageSource(t,e){let n=this,s=this.json,r=this.options;if(this.sourceCache[t]!==void 0)return this.sourceCache[t].then(u=>u.clone());let o=s.images[t],a=self.URL||self.webkitURL,c=o.uri||"",l=!1,h;if(e.isKTX2Loader===!0&&o.bufferView!==void 0)h=n.getDependency("bufferView",o.bufferView).then(function(u){return new Promise(function(f,m){e.parse(u,f,m)})});else{if(o.bufferView!==void 0)c=n.getDependency("bufferView",o.bufferView).then(function(u){l=!0;let f=new Blob([u],{type:o.mimeType});return c=a.createObjectURL(f),c});else if(o.uri===void 0)throw new Error("THREE.GLTFLoader: Image "+t+" is missing URI and bufferView");h=Promise.resolve(c).then(function(u){return new Promise(function(f,m){let y=f;e.isImageBitmapLoader===!0&&(y=function(p){let g=new ze(p);g.needsUpdate=!0,f(g)}),e.load(Hi.resolveURL(u,r.path),y,void 0,m)})})}let d=h.then(function(u){return l===!0&&a.revokeObjectURL(c),bi(u,o),u.userData.mimeType=o.mimeType||tb(o.uri),u}).catch(function(u){throw console.error("THREE.GLTFLoader: Couldn't load texture",c),u});return this.sourceCache[t]=d,d}assignTexture(t,e,n,s){let r=this;return this.getDependency("texture",n.index).then(function(o){if(!o)return null;if(n.texCoord!==void 0&&n.texCoord>0&&(o=o.clone(),o.channel=n.texCoord),r.extensions[Zt.KHR_TEXTURE_TRANSFORM]){let a=n.extensions!==void 0?n.extensions[Zt.KHR_TEXTURE_TRANSFORM]:void 0;if(a){let c=r.associations.get(o);o=r.extensions[Zt.KHR_TEXTURE_TRANSFORM].extendTexture(o,a),r.associations.set(o,c)}}return s!==void 0&&(o.colorSpace=s),t[e]=o,o})}assignFinalMaterial(t){let e=t.geometry,n=t.material,s=e.attributes.tangent===void 0,r=e.attributes.color!==void 0,o=e.attributes.normal===void 0;if(t.isPoints){let a="PointsMaterial:"+n.uuid,c=this.cache.get(a);c||(c=new Ar,Rn.prototype.copy.call(c,n),c.color.copy(n.color),c.map=n.map,c.sizeAttenuation=!1,this.cache.add(a,c)),n=c}else if(t.isLine){let a="LineBasicMaterial:"+n.uuid,c=this.cache.get(a);c||(c=new Er,Rn.prototype.copy.call(c,n),c.color.copy(n.color),c.map=n.map,this.cache.add(a,c)),n=c}if(s||r||o){let a="ClonedMaterial:"+n.uuid+":";s&&(a+="derivative-tangents:"),r&&(a+="vertex-colors:"),o&&(a+="flat-shading:");let c=this.cache.get(a);c||(c=n.clone(),r&&(c.vertexColors=!0),o&&(c.flatShading=!0),s&&(c.normalScale&&(c.normalScale.y*=-1),c.clearcoatNormalScale&&(c.clearcoatNormalScale.y*=-1)),this.cache.add(a,c),this.associations.set(c,this.associations.get(n))),n=c}t.material=n}getMaterialType(){return Ls}loadMaterial(t){let e=this,n=this.json,s=this.extensions,r=n.materials[t],o,a={},c=r.extensions||{},l=[];if(c[Zt.KHR_MATERIALS_UNLIT]){let d=s[Zt.KHR_MATERIALS_UNLIT];o=d.getMaterialType(),l.push(d.extendParams(a,r,e))}else{let d=r.pbrMetallicRoughness||{};if(a.color=new Ft(1,1,1),a.opacity=1,Array.isArray(d.baseColorFactor)){let u=d.baseColorFactor;a.color.setRGB(u[0],u[1],u[2],gn),a.opacity=u[3]}d.baseColorTexture!==void 0&&l.push(e.assignTexture(a,"map",d.baseColorTexture,Pe)),a.metalness=d.metallicFactor!==void 0?d.metallicFactor:1,a.roughness=d.roughnessFactor!==void 0?d.roughnessFactor:1,d.metallicRoughnessTexture!==void 0&&(l.push(e.assignTexture(a,"metalnessMap",d.metallicRoughnessTexture)),l.push(e.assignTexture(a,"roughnessMap",d.metallicRoughnessTexture))),o=this._invokeOne(function(u){return u.getMaterialType&&u.getMaterialType(t)}),l.push(Promise.all(this._invokeAll(function(u){return u.extendMaterialParams&&u.extendMaterialParams(t,a)})))}r.doubleSided===!0&&(a.side=Zn);let h=r.alphaMode||zu.OPAQUE;if(h===zu.BLEND?(a.transparent=!0,a.depthWrite=!1):(a.transparent=!1,h===zu.MASK&&(a.alphaTest=r.alphaCutoff!==void 0?r.alphaCutoff:.5)),r.normalTexture!==void 0&&o!==pi&&(l.push(e.assignTexture(a,"normalMap",r.normalTexture)),a.normalScale=new Kt(1,1),r.normalTexture.scale!==void 0)){let d=r.normalTexture.scale;a.normalScale.set(d,d)}if(r.occlusionTexture!==void 0&&o!==pi&&(l.push(e.assignTexture(a,"aoMap",r.occlusionTexture)),r.occlusionTexture.strength!==void 0&&(a.aoMapIntensity=r.occlusionTexture.strength)),r.emissiveFactor!==void 0&&o!==pi){let d=r.emissiveFactor;a.emissive=new Ft().setRGB(d[0],d[1],d[2],gn)}return r.emissiveTexture!==void 0&&o!==pi&&l.push(e.assignTexture(a,"emissiveMap",r.emissiveTexture,Pe)),Promise.all(l).then(function(){let d=new o(a);return r.name&&(d.name=r.name),bi(d,r),e.associations.set(d,{materials:t}),r.extensions&&Hs(s,d,r),d})}createUniqueName(t){let e=_e.sanitizeNodeName(t||"");return e in this.nodeNamesUsed?e+"_"+ ++this.nodeNamesUsed[e]:(this.nodeNamesUsed[e]=0,e)}loadGeometries(t){let e=this,n=this.extensions,s=this.primitiveCache;function r(a){return n[Zt.KHR_DRACO_MESH_COMPRESSION].decodePrimitive(a,e).then(function(c){return Tm(c,a,e)})}let o=[];for(let a=0,c=t.length;a<c;a++){let l=t[a],h=QM(l),d=s[h];if(d)o.push(d.promise);else{let u;l.extensions&&l.extensions[Zt.KHR_DRACO_MESH_COMPRESSION]?u=r(l):u=Tm(new An,l,e),l.mode===jn.TRIANGLE_STRIP?u=u.then(f=>Bu(f,Ko)):l.mode===jn.TRIANGLE_FAN&&(u=u.then(f=>Bu(f,Br))),s[h]={primitive:l,promise:u},o.push(u)}}return Promise.all(o)}loadMesh(t){let e=this,n=this.json,s=this.extensions,r=n.meshes[t],o=r.primitives,a=[];for(let c=0,l=o.length;c<l;c++){let h=o[c].material===void 0?$M(this.cache):this.getDependency("material",o[c].material);a.push(h)}return a.push(e.loadGeometries(o)),Promise.all(a).then(async function(c){let l=c.slice(0,c.length-1),h=c[c.length-1],d=[];for(let f=0,m=h.length;f<m;f++){let y=h[f],p=o[f],g,x=l[f];if(p.mode===jn.TRIANGLES||p.mode===jn.TRIANGLE_STRIP||p.mode===jn.TRIANGLE_FAN||p.mode===void 0){let M=r.isSkinnedMesh===!0,v=y.hasAttribute("skinIndex")&&y.hasAttribute("skinWeight");M&&v===!1&&console.warn("THREE.GLTFLoader: Missing skinIndex or skinWeight attributes. Skinning disabled."),g=M&&v?new Mo(y,x):new _n(y,x),g.isSkinnedMesh===!0&&g.normalizeSkinWeights()}else if(p.mode===jn.LINES)g=new To(y,x);else if(p.mode===jn.LINE_STRIP)g=new Is(y,x);else if(p.mode===jn.LINE_LOOP)g=new wo(y,x);else if(p.mode===jn.POINTS)g=new Eo(y,x);else throw new Error("THREE.GLTFLoader: Primitive mode unsupported: "+p.mode);Object.keys(g.geometry.morphAttributes).length>0&&jM(g,r),g.name=e.createUniqueName(r.name||"mesh_"+t),bi(g,r),p.extensions&&Hs(s,g,p),e.assignFinalMaterial(g),d.push(g)}for(let f=0,m=d.length;f<m;f++)e.associations.set(d[f],{meshes:t,primitives:f});if(d.length===1)return r.extensions&&Hs(s,d[0],r),d[0];let u=new wn;r.extensions&&Hs(s,u,r),e.associations.set(u,{meshes:t});for(let f=0,m=d.length;f<m;f++)u.add(d[f]);return u})}loadCamera(t){let e,n=this.json.cameras[t],s=n[n.type];if(!s){console.warn("THREE.GLTFLoader: Missing camera parameters.");return}return n.type==="perspective"?e=new Be(ml.radToDeg(s.yfov),s.aspectRatio||1,s.znear||1,s.zfar||2e6):n.type==="orthographic"&&(e=new Ns(-s.xmag,s.xmag,s.ymag,-s.ymag,s.znear,s.zfar)),n.name&&(e.name=this.createUniqueName(n.name)),bi(e,n),Promise.resolve(e)}loadSkin(t){let e=this.json.skins[t],n=[];for(let s=0,r=e.joints.length;s<r;s++)n.push(this._loadNodeShallow(e.joints[s]));return e.inverseBindMatrices!==void 0?n.push(this.getDependency("accessor",e.inverseBindMatrices)):n.push(null),Promise.all(n).then(function(s){let r=s.pop(),o=s,a=[],c=[];for(let l=0,h=o.length;l<h;l++){let d=o[l];if(d){a.push(d);let u=new Bt;r!==null&&u.fromArray(r.array,l*16),c.push(u)}else console.warn('THREE.GLTFLoader: Joint "%s" could not be found.',e.joints[l])}return new bo(a,c)})}loadAnimation(t){let e=this.json,n=this,s=e.animations[t],r=s.name?s.name:"animation_"+t,o=[],a=[],c=[],l=[],h=[];for(let d=0,u=s.channels.length;d<u;d++){let f=s.channels[d],m=s.samplers[f.sampler],y=f.target,p=y.node,g=s.parameters!==void 0?s.parameters[m.input]:m.input,x=s.parameters!==void 0?s.parameters[m.output]:m.output;y.node!==void 0&&(o.push(this.getDependency("node",p)),a.push(this.getDependency("accessor",g)),c.push(this.getDependency("accessor",x)),l.push(m),h.push(y))}return Promise.all([Promise.all(o),Promise.all(a),Promise.all(c),Promise.all(l),Promise.all(h)]).then(function(d){let u=d[0],f=d[1],m=d[2],y=d[3],p=d[4],g=[];for(let M=0,v=u.length;M<v;M++){let E=u[M],w=f[M],_=m[M],b=y[M],P=p[M];if(E===void 0)continue;E.updateMatrix&&E.updateMatrix();let C=n._createAnimationTracks(E,w,_,b,P);if(C)for(let L=0;L<C.length;L++)g.push(C[L])}let x=new Do(r,void 0,g);return bi(x,s),x})}createNodeMesh(t){let e=this.json,n=this,s=e.nodes[t];return s.mesh===void 0?null:n.getDependency("mesh",s.mesh).then(function(r){let o=n._getNodeRef(n.meshCache,s.mesh,r);return s.weights!==void 0&&o.traverse(function(a){if(a.isMesh)for(let c=0,l=s.weights.length;c<l;c++)a.morphTargetInfluences[c]=s.weights[c]}),o})}loadNode(t){let e=this.json,n=this,s=e.nodes[t],r=n._loadNodeShallow(t),o=[],a=s.children||[];for(let l=0,h=a.length;l<h;l++)o.push(n.getDependency("node",a[l]));let c=s.skin===void 0?Promise.resolve(null):n.getDependency("skin",s.skin);return Promise.all([r,Promise.all(o),c]).then(function(l){let h=l[0],d=l[1],u=l[2];u!==null&&h.traverse(function(f){f.isSkinnedMesh&&f.bind(u,eb)});for(let f=0,m=d.length;f<m;f++)h.add(d[f]);if(h.userData.pivot!==void 0&&d.length>0){let f=h.userData.pivot,m=d[0];h.pivot=new H().fromArray(f),h.position.x-=f[0],h.position.y-=f[1],h.position.z-=f[2],m.position.set(0,0,0),delete h.userData.pivot}return h})}_loadNodeShallow(t){let e=this.json,n=this.extensions,s=this;if(this.nodeCache[t]!==void 0)return this.nodeCache[t];let r=e.nodes[t],o=r.name?s.createUniqueName(r.name):"",a=[],c=s._invokeOne(function(l){return l.createNodeMesh&&l.createNodeMesh(t)});return c&&a.push(c),r.camera!==void 0&&a.push(s.getDependency("camera",r.camera).then(function(l){return s._getNodeRef(s.cameraCache,r.camera,l)})),s._invokeAll(function(l){return l.createNodeAttachment&&l.createNodeAttachment(t)}).forEach(function(l){a.push(l)}),this.nodeCache[t]=Promise.all(a).then(function(l){let h;if(r.isBone===!0?h=new Tr:l.length>1?h=new wn:l.length===1?h=l[0]:h=new Te,h!==l[0])for(let d=0,u=l.length;d<u;d++)h.add(l[d]);if(r.name&&(h.userData.name=r.name,h.name=o),bi(h,r),r.extensions&&Hs(n,h,r),r.matrix!==void 0){let d=new Bt;d.fromArray(r.matrix),h.applyMatrix4(d)}else r.translation!==void 0&&h.position.fromArray(r.translation),r.rotation!==void 0&&h.quaternion.fromArray(r.rotation),r.scale!==void 0&&h.scale.fromArray(r.scale);if(!s.associations.has(h))s.associations.set(h,{});else if(r.mesh!==void 0&&s.meshCache.refs[r.mesh]>1){let d=s.associations.get(h);s.associations.set(h,{...d})}return s.associations.get(h).nodes=t,h}),this.nodeCache[t]}loadScene(t){let e=this.extensions,n=this.json.scenes[t],s=this,r=new wn;n.name&&(r.name=s.createUniqueName(n.name)),bi(r,n),n.extensions&&Hs(e,r,n);let o=n.nodes||[],a=[];for(let c=0,l=o.length;c<l;c++)a.push(s.getDependency("node",o[c]));return Promise.all(a).then(function(c){for(let h=0,d=c.length;h<d;h++){let u=c[h];u.parent!==null?r.add(_m(u)):r.add(u)}let l=h=>{let d=new Map;for(let[u,f]of s.associations)(u instanceof Rn||u instanceof ze)&&d.set(u,f);return h.traverse(u=>{let f=s.associations.get(u);f!=null&&d.set(u,f)}),d};return s.associations=l(r),r})}_createAnimationTracks(t,e,n,s,r){let o=[],a=t.name?t.name:t.uuid,c=[];function l(f){f.morphTargetInfluences&&c.push(f.name?f.name:f.uuid)}ds[r.path]===ds.weights?(l(t),t.isGroup&&t.children.forEach(l)):c.push(a);let h;switch(ds[r.path]){case ds.weights:h=Bi;break;case ds.rotation:h=ki;break;case ds.translation:case ds.scale:h=ls;break;default:switch(n.itemSize){case 1:h=Bi;break;case 2:case 3:default:h=ls;break}break}let d=s.interpolation!==void 0?ZM[s.interpolation]:Rs,u=this._getArrayFromAccessor(n);for(let f=0,m=c.length;f<m;f++){let y=new h(c[f]+"."+ds[r.path],e.array,u,d);s.interpolation==="CUBICSPLINE"&&this._createCubicSplineTrackInterpolant(y),o.push(y)}return o}_getArrayFromAccessor(t){let e=t.array;if(t.normalized){let n=dd(e.constructor),s=new Float32Array(e.length);for(let r=0,o=e.length;r<o;r++)s[r]=e[r]*n;e=s}return e}_createCubicSplineTrackInterpolant(t){t.createInterpolant=function(n){let s=this instanceof ki?hd:Tl;return new s(this.times,this.values,this.getValueSize()/3,n)},t.createInterpolant.isInterpolantFactoryMethodGLTFCubicSpline=!0}}});var Cm={};Qm(Cm,{DISPLAY_MM:()=>fs,LOGIC:()=>ta,MOTION:()=>Si,Phone3D:()=>El,SCREEN_M:()=>ib,SCREEN_MM:()=>Mn,default:()=>sb});var Mn,ib,ta,fs,Si,Wi,Vr,Am,Rm,wl,El,sb,Pm=_s(()=>{Ml();Em();qs();Mn={w:72.73,h:157.49,z:4.31},ib={w:Mn.w/1e3,h:Mn.h/1e3,z:Mn.z/1e3},ta={w:412,h:892},fs={w:72.73,h:157.49,z:4.31,r:7.5,bevel:.08},Si={breathY:[55e-5,26e-5,12e-5],breathX:[34e-5,16e-5],breathRoll:.0011,breathW:2.1,breathZeta:1,kbLiftM:.009,kickM:.0022,kickTilt:.01},Wi=.001,Vr=i=>new H(i[0],i[1],i[2]),Am=(i,t)=>[i[1]*t[2]-i[2]*t[1],i[2]*t[0]-i[0]*t[2],i[0]*t[1]-i[1]*t[0]],Rm=i=>{let t=Math.hypot(i[0],i[1],i[2])||1;return[i[0]/t,i[1]/t,i[2]/t]},wl=(i,t,e)=>i<t?t:i>e?e:i,El=class{constructor(t,e={}){if(!t)throw new Error("Phone3D: \u7F3A\u5C11 #phone canvas");if(t.__dshPhone3D)throw new Error("Phone3D: #phone \u4E0A\u5DF2\u6709\u5B9E\u4F8B");t.__dshPhone3D=this,this.canvas=t,this.camera=e.camera||null,this.dist=e.dist??.3,this.low=e.low??-.02,this.tilt=e.tilt??Rt("tilt3d",.32),this.drop=0,this.dissolve=0,this.shake=0,this.visible=!0,this.time=0,this.breathOn=!0,this.breath={x:0,y:0,roll:0,vx:0,vy:0,vr:0},this.kbLift=0,this.kick=0,this.motion={dx:0,dy:0,roll:0,dropPitch:0},this.display=null,this.model=new Float32Array(16),this.loaded=!1,this.triangles=0,this.nodes=0,this.screenArea=null,this.bbox=null,this._css=[0,0],this._filter="",this._shown=!0,this._shrunk=!1,this._lastDraw=null,this.renderer=new _l({canvas:t,alpha:!0,antialias:!0,premultipliedAlpha:!0,powerPreference:"high-performance"}),this.renderer.setPixelRatio(Math.min(window.devicePixelRatio||1,2)),this.renderer.outputColorSpace=Pe,this.renderer.toneMapping=Ho,this.renderer.toneMappingExposure=1.05,this.renderer.setClearColor(0,0),this.scene=new _o,this.camera3=new Be(37,16/9,.01,60),this.rig=new wn,this.scene.add(this.rig),this.rig.add(new Fo(16054010,10130828,1.15));let n=new hs(16773858,2.1);n.position.set(.45,.85,.75),this.rig.add(n);let s=new hs(13162751,.9);s.position.set(-.7,-.2,-.6),this.rig.add(s),this.root=new wn,this.root.matrixAutoUpdate=!1,this.scene.add(this.root),this._buildEnv()}_buildEnv(){let n=document.createElement("canvas");n.width=1024,n.height=512;let s=n.getContext("2d"),r=s.createLinearGradient(0,0,0,512);r.addColorStop(0,"#f2ece1"),r.addColorStop(.22,"#dad7d1"),r.addColorStop(.34,"#c3beb5"),r.addColorStop(.46,"#b6b0a7"),r.addColorStop(.5,"#f3f7fd"),r.addColorStop(.56,"#c4bdb1"),r.addColorStop(.76,"#a79f94"),r.addColorStop(1,"#7c766e"),s.fillStyle=r,s.fillRect(0,0,1024,512);let o=16,a=512*.2,c=512*.3;for(let m=0;m<o;m++){let y=m/o*1024,p=1024/o,g=s.createLinearGradient(0,a,0,a+c);g.addColorStop(0,"rgba(255,255,255,0.98)"),g.addColorStop(.52,"rgba(230,240,255,0.95)"),g.addColorStop(1,"rgba(166,182,202,0.9)"),s.fillStyle=g,s.fillRect(y+p*.11,a,p*.78,c),s.fillStyle="rgba(54,51,47,0.92)",s.fillRect(y+p*.11+p*.78-1.2,a,2.4,c),s.fillRect(y+p*.11,a,p*.78,2.4),s.fillRect(y+p*.11,a+c-2.4,p*.78,2.4)}for(let m=0;m<o;m++){let y=m/o*1024+1024/o*.5;s.fillStyle="rgba(255,250,238,0.95)",s.fillRect(y-12,512*.09,24,512*.03)}let l=168/360*1024,h=81/180*512,d=s.createRadialGradient(l,h,1,l,h,1024*.05);d.addColorStop(0,"rgba(255,242,225,1)"),d.addColorStop(.35,"rgba(255,236,205,0.35)"),d.addColorStop(1,"rgba(255,236,205,0)"),s.fillStyle=d,s.fillRect(0,0,1024,512);let u=new Ro(n);u.mapping=Fr,u.colorSpace=Pe;let f=new zr(this.renderer);try{this.envRT=f.fromEquirectangular(u),this.scene.environment=this.envRT.texture,this.scene.environmentIntensity=.85}finally{f.dispose(),u.dispose()}}async load(t){let e=performance.now(),n=await fetch(t,{cache:"force-cache"});if(!n.ok)throw new Error(`GLB fetch ${n.status} ${t}`);let s=await n.arrayBuffer(),r=new bl,a=(await new Promise((u,f)=>{try{r.parse(s,"",u,f)}catch(m){f(m)}})).scene;a.updateMatrixWorld(!0);let c=new xn().setFromObject(a);this.bbox={min:c.min.toArray(),max:c.max.toArray()},this.root.add(a),this.glb=a,this.screenArea=a.getObjectByName("screen_area")||null,this.screenArea||console.warn("[phone3d] screen_area \u7F3A\u5931 \u2192 \u5C4F\u5E55\u56DB\u89D2\u9000\u56DE\u672C\u5730\u70B9"),this.display=this._measureDisplay(a);let l=0,h=0;a.traverse(u=>{if(h++,!u.isMesh||!u.geometry)return;let f=u.geometry;l+=(f.index?f.index.count:f.attributes.position.count)/3}),this.triangles=Math.round(l),this.nodes=h,this._applyMaterials(a),this.loaded=!0;let d=this.display;return console.log(`[phone3d] loaded ${Math.round(performance.now()-e)}ms \xB7 nodes=${h} tris=${this.triangles} screen_area=${!!this.screenArea}`),console.log(`[phone3d] display ${d.w.toFixed(2)}\xD7${d.h.toFixed(2)}mm z=+${d.z.toFixed(3)} r=${d.r.toFixed(3)}mm \u2192 cornerInset=${d.cornerInset.toFixed(3)}mm rCss=${d.rCss.toFixed(1)}px (${d.source})`),this}_measureDisplay(t){let e=null;t.traverse(M=>{!M.isMesh||!M.geometry||!e&&/screen[-_]?preview/i.test(M.name||"")&&(e=M)});let n=null;t.traverse(M=>{!M.isMesh||!M.geometry||!n&&/glass[-_]?front/i.test(M.name||"")&&(n=M)});let s={source:"fallback-constant",w:fs.w,h:fs.h,z:fs.z,r:fs.r,node:this.screenArea||this.glb,localZ:0};if(!e)return{...s,...this._displayDerived(s,null)};e.updateMatrixWorld(!0);let r=e.geometry.attributes.position,o=r.count,a=new H,c=0,l=0,h=1/0,d=-1/0;for(let M=0;M<o;M++)a.fromBufferAttribute(r,M),c=Math.max(c,Math.abs(a.x)),l=Math.max(l,Math.abs(a.y)),h=Math.min(h,a.z),d=Math.max(d,a.z);let u=Math.max(.002,(d-h)*.25),f=[];for(let M=0;M<o;M++)a.fromBufferAttribute(r,M),!(a.z<d-u)&&(a.x<=0||a.y<=0||f.push([a.x,a.y]));let m=fs.r,y=0;if(f.length>=8){let M=Array.from(new Set(f.map(b=>+b[1].toFixed(4)))).sort((b,P)=>b-P),v=[];for(let b of M){let P=-1/0;for(let C of f)Math.abs(C[1]-b)<1e-4&&C[0]>P&&(P=C[0]);P>-1/0&&v.push([b,P])}let E=0;for(let[b,P]of v)b>l-.05&&P>E&&(E=P);let w=c-E,_=null;for(let b=w;b<=w+2.5;b+=.005){let P=c-b,C=l-b,L=0,D=0,I=-1/0;for(let[A,U]of v){if(A<C)continue;let O=A-C;if(O>b)continue;let $=P+Math.sqrt(Math.max(0,b*b-O*O))-U;L+=$*$,D++,$>I&&(I=$)}if(D>=6&&I<.05){let A=Math.sqrt(L/D);(!_||A<_.err)&&(_={r:b,err:A,maxErr:I})}}_&&(m=_.r,y=_.err)}let p=null,g=!1;if(n){n.updateMatrixWorld(!0);let M=n.geometry.attributes.position,v=-1/0;for(let w=0;w<M.count;w++)a.fromBufferAttribute(M,w),v=Math.max(v,a.z);p=(v+(n.position?n.position.z:0))/1e3;let E=(d+e.position.z)/1e3;g=p>E+1e-5}let x={source:"GEO-screen-preview",w:c*2,h:l*2,z:d+e.position.z,r:m,rmse:y,node:e,localZ:d};return x.glassZ=p,x.glassOccludes=g,{...x,...this._displayDerived(x,y)}}_displayDerived(t,e){let n=t.glassOccludes?Math.max(fs.bevel,.25):fs.bevel,s=t.r,r=s+n,o=r/(t.w/2)*(ta.w/2),a=t.w/2,c=t.h/2,l=r*(1-1/Math.SQRT2),h=s*(1-1/Math.SQRT2),d=[[-a,c,t.localZ],[a,c,t.localZ],[a,-c,t.localZ],[-a,-c,t.localZ]],u=[[-a+l,c-l,t.localZ],[a-l,c-l,t.localZ],[a-l,-c+l,t.localZ],[-a+l,-c+l,t.localZ]],f=[[-a+h,c-h,t.localZ],[a-h,c-h,t.localZ],[a-h,-c+h,t.localZ],[-a+h,-c+h,t.localZ]];return{...t,bevel:n,rPlate:s,rSafe:r,rCss:o,cornerInset:l,rmse:e||0,quadLocal:d,visibleLocal:u,plateLocal:f}}_applyMaterials(t){let e={"MAT-Black cover glass":{metalness:0,roughness:.035,env:1.35,clearcoat:1,clearcoatRoughness:.03},"MAT-Optical blue":{metalness:.9,roughness:.08,env:1.8},"MAT-USB brushed steel":{metalness:1,roughness:.34,env:1.2},"MAT-USB contacts":{metalness:1,roughness:.22,env:1.3},"MAT-Black seals":{metalness:0,roughness:.85,env:.5},"MAT-Flash diffuser":{metalness:0,roughness:.45,env:1}},n={"MAT-Green satin back":{color:"#e6e4de",metalness:0,roughness:.4,env:1,clearcoat:.5,clearcoatRoughness:.36,ior:1.5},"MAT-Green anodized frame":{color:"#c8c6c1",metalness:1,roughness:.32,env:1.25,clearcoat:0},"MAT-Polished green rim":{color:"#e2e0db",metalness:1,roughness:.14,env:1.45},"MAT-Camera green":{color:"#e0ddd7",metalness:0,roughness:.38,env:1,clearcoat:.35,clearcoatRoughness:.4},"MAT-Printed silver":{color:"#8e8c88",metalness:.35,roughness:.45,env:1},"MAT-Antenna dark green polymer":{color:"#2c2b29",metalness:0,roughness:.75,env:.6}};t.traverse(s=>{if(!s.isMesh)return;let r=Array.isArray(s.material)?s.material:[s.material];for(let o of r){if(!o)continue;let a=n[o.name]||e[o.name];a?(a.color&&o.color.set(a.color),a.metalness!==void 0&&(o.metalness=a.metalness),a.roughness!==void 0&&(o.roughness=a.roughness),a.clearcoat!==void 0&&"clearcoat"in o&&(o.clearcoat=a.clearcoat),a.clearcoatRoughness!==void 0&&"clearcoatRoughness"in o&&(o.clearcoatRoughness=a.clearcoatRoughness),a.ior!==void 0&&"ior"in o&&(o.ior=a.ior),a.env!==void 0&&(o.envMapIntensity=a.env)):o.isMeshStandardMaterial&&(o.metalness=Math.min(o.metalness,.85)),o.isMeshStandardMaterial&&(o.side=Kn),o.needsUpdate=!0}})}center(t=this.camera){let{fwd:e,up:n}=t.basis(),s=t.pos;return[s[0]+e[0]*this.dist+n[0]*this.low,s[1]+e[1]*this.dist+n[1]*this.low,s[2]+e[2]*this.dist+n[2]*this.low]}axes(t=this.camera){let{fwd:e,up:n}=t.basis(),s=[-e[0]+n[0]*this.tilt,-e[1]+n[1]*this.tilt,-e[2]+n[2]*this.tilt];s=Rm(s);let r=Rm(Am(n,s)),o=Am(s,r);return{x:r,y:o,n:s}}update(t,e,n,s){let r=e&&typeof e.basis=="function",o=r?e:n,a=r?n:s,c=r?s:arguments[3];if(!o||typeof o.basis!="function"||this.visible===!1)return;this.camera=o;let l=Number.isFinite(c)?c:this.time+Math.max(0,t);this.time=l,this._updateHandheld(t),this.shake=Math.max(0,this.shake-t*2.2);let h=Math.max(2,Math.round(a[0])),d=Math.max(2,Math.round(a[1]));(h!==this._css[0]||d!==this._css[1])&&(this._css=[h,d],this._shrunk=!1,this.renderer.setPixelRatio(Math.min(window.devicePixelRatio||1,2)),this.renderer.setSize(h,d,!1),this._lastDraw=[this.canvas.width,this.canvas.height]);let{x:u,y:f,n:m}=this.axes(o),y=this.center(o),{up:p,fwd:g}=o.basis(),x=this.drop*.2,M=this.drop*.055,v=Math.sin(this.shake*90)*.35+Math.sin(this.shake*37)*.65,E=this.breath,w=E.y+Si.kbLiftM*this.kbLift+Si.kickM*this.kick,_=E.x,b=y[0]-p[0]*x+g[0]*M+u[0]*(this.shake*v*.004+_)+p[0]*w,P=y[1]-p[1]*x+g[1]*M+u[1]*(this.shake*v*.004+_)+p[1]*w,C=y[2]-p[2]*x+g[2]*M+u[2]*(this.shake*v*.004+_)+p[2]*w,L=Math.cos(E.roll),D=Math.sin(E.roll),I=[u[0]*L-f[0]*D,u[1]*L-f[1]*D,u[2]*L-f[2]*D],A=[f[0]*L+u[0]*D,f[1]*L+u[1]*D,f[2]*L+u[2]*D],U=this.drop*.42-.008*this.kbLift+Si.kickTilt*this.kick,O=Math.cos(U),B=Math.sin(U),$=[A[0]*O+m[0]*B,A[1]*O+m[1]*B,A[2]*O+m[2]*B],z=[m[0]*O-A[0]*B,m[1]*O-A[1]*B,m[2]*O-A[2]*B];this.motion.dx=_,this.motion.dy=w,this.motion.roll=E.roll,this.motion.dropPitch=U;let V=this.model;if(V[0]=I[0],V[1]=I[1],V[2]=I[2],V[3]=0,V[4]=$[0],V[5]=$[1],V[6]=$[2],V[7]=0,V[8]=z[0],V[9]=z[1],V[10]=z[2],V[11]=0,V[12]=b,V[13]=P,V[14]=C,V[15]=1,this.glb){let Z=this.root.matrix.elements;Z[0]=I[0]*Wi,Z[1]=I[1]*Wi,Z[2]=I[2]*Wi,Z[3]=0,Z[4]=$[0]*Wi,Z[5]=$[1]*Wi,Z[6]=$[2]*Wi,Z[7]=0,Z[8]=z[0]*Wi,Z[9]=z[1]*Wi,Z[10]=z[2]*Wi,Z[11]=0,Z[12]=b,Z[13]=P,Z[14]=C,Z[15]=1,this.root.updateMatrixWorld(!0)}this.rig.quaternion.setFromRotationMatrix(new Bt().makeBasis(Vr(I),Vr($),Vr(z))),this._syncCamera(o,a)}_updateHandheld(t){let e=Math.min(.05,Math.max(0,t||0)),n=this.time,s=0,r=0,o=0;if(this.breathOn){let d=Si.breathY,u=Si.breathX;s=d[0]*Math.sin(n*.31)+d[1]*Math.sin(n*.73+1.7)+d[2]*Math.sin(n*1.31+4.1),r=u[0]*Math.sin(n*.23+2.2)+u[1]*Math.sin(n*.61+.7),o=Si.breathRoll*Math.sin(n*.27+.4)}if(e<=0)return;let a=Si.breathW,c=a*a,l=2*Si.breathZeta*a,h=this.breath;h.vy+=(c*(s-h.y)-l*h.vy)*e,h.y+=h.vy*e,h.vx+=(c*(r-h.x)-l*h.vx)*e,h.x+=h.vx*e,h.vr+=(c*(o-h.roll)-l*h.vr)*e,h.roll+=h.vr*e}_syncCamera(t,e){let{right:n,up:s,fwd:r}=t.basis(),o=this.camera3;o.position.set(t.pos[0],t.pos[1],t.pos[2]);let a=new Bt().makeBasis(Vr(n),Vr(s),Vr(r).negate());o.quaternion.setFromRotationMatrix(a),o.fov=t.fov,o.aspect=Math.max(.01,e[0]/e[1]),o.updateProjectionMatrix(),o.updateMatrixWorld()}screenCorners(){let t=this.display,e=t&&t.node||this.screenArea||null,n=t?t.quadLocal:[[-Mn.w/2,Mn.h/2,0],[Mn.w/2,Mn.h/2,0],[Mn.w/2,-Mn.h/2,0],[-Mn.w/2,-Mn.h/2,0]],s=e?e.matrixWorld.elements:this.root.matrix.elements,r=e?0:Mn.z,o=[];for(let[a,c,l]of n){let h=a,d=c,u=l+r;o.push([s[0]*h+s[4]*d+s[8]*u+s[12],s[1]*h+s[5]*d+s[9]*u+s[13],s[2]*h+s[6]*d+s[10]*u+s[14]])}return o}displayInfo(){let t=this.display;if(!t)return null;let n=(t.node||this.screenArea||this.root).matrixWorld.elements,s=r=>[n[0]*r[0]+n[4]*r[1]+n[8]*r[2]+n[12],n[1]*r[0]+n[5]*r[1]+n[9]*r[2]+n[13],n[2]*r[0]+n[6]*r[1]+n[10]*r[2]+n[14]];return{source:t.source,w:+t.w.toFixed(4),h:+t.h.toFixed(4),z:+t.z.toFixed(4),rPlate:+t.rPlate.toFixed(4),rSafe:+t.rSafe.toFixed(4),rCss:+t.rCss.toFixed(3),bevel:t.bevel,cornerInset:+t.cornerInset.toFixed(4),rmse:+(t.rmse||0).toFixed(5),glassZ:t.glassZ==null?null:+(t.glassZ*1e3).toFixed(4),glassOccludes:!!t.glassOccludes,quadLocal:t.quadLocal.map(r=>r.map(o=>+o.toFixed(4))),visibleLocal:t.visibleLocal.map(r=>r.map(o=>+o.toFixed(4))),plateLocal:t.plateLocal.map(r=>r.map(o=>+o.toFixed(4))),visibleCorners:t.visibleLocal.map(s),plateCorners:t.plateLocal.map(s),logic:ta}}extent(t,e,n){if(!this.bbox)return null;let{min:s,max:r}=this.bbox,o=this.root.matrix.elements,a=1e9,c=-1e9,l=1e9,h=-1e9,d=0;for(let[f,m,y]of[[0,0,0],[1,0,0],[0,1,0],[0,0,1],[1,1,0],[1,0,1],[0,1,1],[1,1,1]]){let p=f?r[0]:s[0],g=m?r[1]:s[1],x=y?r[2]:s[2],M=[o[0]*p+o[4]*g+o[8]*x+o[12],o[1]*p+o[5]*g+o[9]*x+o[13],o[2]*p+o[6]*g+o[10]*x+o[14]],v=t.project(M,e,n);if(v.behind){d++;continue}v.x<a&&(a=v.x),v.x>c&&(c=v.x),v.y<l&&(l=v.y),v.y>h&&(h=v.y)}let u=this.screenCorners().map(f=>{let m=t.project(f,e,n);return m.behind?[Math.round(m.x),Math.round(m.y)]:[Math.round(m.x),Math.round(m.y)]});return{kind:"glb",nodes:this.nodes,triangles:this.triangles,minx:a,maxx:c,miny:l,maxy:h,behind:d,bboxMM:{min:this.bbox.min.map(f=>+f.toFixed(2)),max:this.bbox.max.map(f=>+f.toFixed(2))},screenCorners:u,screenCornersWorld:this.screenCorners().map(f=>f.map(m=>+m.toFixed(5))),screenMM:Mn,logic:ta,model:Array.from(this.model).map(f=>+f.toFixed(5))}}stats(){let t=this.display;return{kind:"glb",nodes:this.nodes,triangles:this.triangles,drawCalls:this.renderer.info.render.calls,bboxMM:this.bbox?{min:this.bbox.min.map(e=>+e.toFixed(2)),max:this.bbox.max.map(e=>+e.toFixed(2))}:null,screenArea:!!this.screenArea,screenMM:Mn,display:t?{source:t.source,w:+t.w.toFixed(3),h:+t.h.toFixed(3),z:+t.z.toFixed(3),r:+t.rPlate.toFixed(3),rCss:+t.rCss.toFixed(2),cornerInset:+t.cornerInset.toFixed(3),bevel:t.bevel,rmse:+(t.rmse||0).toFixed(5),glassOccludes:!!t.glassOccludes}:null,logic:ta,pose:{dist:this.dist,low:this.low,tilt:this.tilt,drop:+this.drop.toFixed(3),visible:this.visible},breath:{on:this.breathOn,x:+(this.breath.x*1e3).toFixed(3),y:+(this.breath.y*1e3).toFixed(3),rollDeg:+(this.breath.roll*180/Math.PI).toFixed(4),dxMm:+(this.motion.dx*1e3).toFixed(3),dyMm:+(this.motion.dy*1e3).toFixed(3)},kb:{lift:+this.kbLift.toFixed(4),liftM:+(Si.kbLiftM*this.kbLift).toFixed(5)},kick:+this.kick.toFixed(4),time:+this.time.toFixed(3),canvas:this._shrunk?this._lastDraw||[2,2]:[this.canvas.width,this.canvas.height]}}setLook(t){let e=wl(t.bright??1,0,3),n=wl(t.saturate??1,0,2),s=wl(t.blur??0,0,14),r=wl(t.opacity??1,0,1),o=`brightness(${e.toFixed(3)}) saturate(${n.toFixed(3)})`+(s>.02?` blur(${s.toFixed(2)}px)`:"");o!==this._filter&&(this._filter=o,this.canvas.style.filter=o),r!==this._opacity&&(this._opacity=r,this.canvas.style.opacity=r>=.999?"":String(r))}render(t=1.05){return!this.loaded||this.visible===!1?!1:(this.renderer.toneMappingExposure=t,this.canvas.style.display="",this._shown=!0,this.renderer.render(this.scene,this.camera3),!0)}hideCanvas(){if(this._shown){this._shown=!1,this.canvas.style.display="none",this._shrunk=!0,this._css=[0,0],this.canvas.width=2,this.canvas.height=2;return}this._shrunk||(this._shrunk=!0,this.canvas.style.display="none",this._css=[0,0],this.canvas.width=2,this.canvas.height=2)}},sb=El});var t0=(i,t)=>{if(!i.getShaderParameter(t,i.COMPILE_STATUS)){let e=i.getShaderInfoLog(t)||"";throw new Error("shader compile: "+e)}};function Bd(i){let t=i.getContext("webgl2",{antialias:!1,alpha:!1,depth:!0,stencil:!1,dither:!1,desynchronized:!0,powerPreference:"high-performance",preserveDrawingBuffer:!1});if(!t)throw new Error("WebGL2 \u4E0D\u53EF\u7528");let e={colorFloat:!!t.getExtension("EXT_color_buffer_float"),colorHalf:!!t.getExtension("EXT_color_buffer_half_float"),floatBlend:!!t.getExtension("EXT_float_blend"),pointSize:t.getParameter(t.ALIASED_POINT_SIZE_RANGE),maxTex:t.getParameter(t.MAX_TEXTURE_SIZE)};return e.hdr=e.colorFloat||e.colorHalf,{gl:t,caps:e}}function Ud(i,t,e){let n=i.createShader(t);return i.shaderSource(n,e),i.compileShader(n),t0(i,n),n}function $e(i,t,e){let n=i.createProgram();if(i.attachShader(n,Ud(i,i.VERTEX_SHADER,t)),i.attachShader(n,Ud(i,i.FRAGMENT_SHADER,e)),i.linkProgram(n),!i.getProgramParameter(n,i.LINK_STATUS))throw new Error("program link: "+(i.getProgramInfoLog(n)||""));return n}function Je(i,t,e){let n={};for(let s of e)n[s]=i.getUniformLocation(t,s);return n}function kd(i){let t=i.createVertexArray(),e=i.createBuffer();i.bindVertexArray(t),i.bindBuffer(i.ARRAY_BUFFER,e);let n=new Float32Array([-1,-1,0,0,3,-1,2,0,-1,3,0,2]);return i.bufferData(i.ARRAY_BUFFER,n,i.STATIC_DRAW),i.enableVertexAttribArray(0),i.vertexAttribPointer(0,2,i.FLOAT,!1,16,0),i.enableVertexAttribArray(1),i.vertexAttribPointer(1,2,i.FLOAT,!1,16,8),i.bindVertexArray(null),t}function Ne(i,t){i.bindVertexArray(t),i.drawArrays(i.TRIANGLES,0,3),i.bindVertexArray(null)}var Od=i=>i.LINEAR,ln=class{constructor(t,e,n,s={}){this.gl=t,this.hdr=!!s.hdr,this.hasDepth=!!s.depth,this.fb=t.createFramebuffer(),this.tex=t.createTexture(),this.depthTex=null,this.w=0,this.h=0,this.resize(e,n)}resize(t,e){let n=this.gl;t=Math.max(1,Math.floor(t)),e=Math.max(1,Math.floor(e)),!(t===this.w&&e===this.h)&&(this.w=t,this.h=e,n.bindTexture(n.TEXTURE_2D,this.tex),n.texImage2D(n.TEXTURE_2D,0,this.hdr?n.RGBA16F:n.RGBA8,t,e,0,n.RGBA,this.hdr?n.HALF_FLOAT:n.UNSIGNED_BYTE,null),n.texParameteri(n.TEXTURE_2D,n.TEXTURE_MIN_FILTER,Od(n)),n.texParameteri(n.TEXTURE_2D,n.TEXTURE_MAG_FILTER,Od(n)),n.texParameteri(n.TEXTURE_2D,n.TEXTURE_WRAP_S,n.CLAMP_TO_EDGE),n.texParameteri(n.TEXTURE_2D,n.TEXTURE_WRAP_T,n.CLAMP_TO_EDGE),this.hasDepth&&(this.depthTex||(this.depthTex=n.createTexture()),n.bindTexture(n.TEXTURE_2D,this.depthTex),n.texImage2D(n.TEXTURE_2D,0,n.DEPTH_COMPONENT24,t,e,0,n.DEPTH_COMPONENT,n.UNSIGNED_INT,null),n.texParameteri(n.TEXTURE_2D,n.TEXTURE_MIN_FILTER,n.NEAREST),n.texParameteri(n.TEXTURE_2D,n.TEXTURE_MAG_FILTER,n.NEAREST),n.texParameteri(n.TEXTURE_2D,n.TEXTURE_WRAP_S,n.CLAMP_TO_EDGE),n.texParameteri(n.TEXTURE_2D,n.TEXTURE_WRAP_T,n.CLAMP_TO_EDGE)),n.bindFramebuffer(n.FRAMEBUFFER,this.fb),n.framebufferTexture2D(n.FRAMEBUFFER,n.COLOR_ATTACHMENT0,n.TEXTURE_2D,this.tex,0),this.hasDepth&&n.framebufferTexture2D(n.FRAMEBUFFER,n.DEPTH_ATTACHMENT,n.TEXTURE_2D,this.depthTex,0),n.bindFramebuffer(n.FRAMEBUFFER,null),n.bindTexture(n.TEXTURE_2D,null))}bind(){let t=this.gl;t.bindFramebuffer(t.FRAMEBUFFER,this.fb),t.viewport(0,0,this.w,this.h)}dispose(){let t=this.gl;t.deleteFramebuffer(this.fb),t.deleteTexture(this.tex),this.depthTex&&t.deleteTexture(this.depthTex)}};function Ws(i){i.bindFramebuffer(i.FRAMEBUFFER,null)}var ua=Math.PI/180,zd=[0,1,0],Hd=(i,t)=>[i[1]*t[2]-i[2]*t[1],i[2]*t[0]-i[0]*t[2],i[0]*t[1]-i[1]*t[0]],da=i=>{let t=Math.hypot(i[0],i[1],i[2])||1;return[i[0]/t,i[1]/t,i[2]/t]};function e0(i,t){let e=i*ua,n=t*ua;return da([Math.sin(e)*Math.cos(n),Math.sin(n),Math.cos(e)*Math.cos(n)])}function Kr(i){let t=i*ua;return da([Math.sin(t),0,Math.cos(t)])}var Xs=class{constructor(){this.pos=[0,0,0],this.yaw=0,this.pitch=0,this.fov=45,this.up=zd}set({pos:t,yaw:e,pitch:n,fov:s}){return t&&(this.pos=t.slice()),e!==void 0&&(this.yaw=e),n!==void 0&&(this.pitch=n),s!==void 0&&(this.fov=s),this}basis(){let t=e0(this.yaw,this.pitch),e=da(Hd(t,zd)),n=da(Hd(e,t));return{right:e,up:n,fwd:t}}focal(t){return t*.5/Math.tan(this.fov*ua/2)}project(t,e,n){let{right:s,up:r,fwd:o}=this.basis(),a=[t[0]-this.pos[0],t[1]-this.pos[1],t[2]-this.pos[2]],c=a[0]*o[0]+a[1]*o[1]+a[2]*o[2],l=this.focal(n),h=(a[0]*s[0]+a[1]*s[1]+a[2]*s[2])*l/c,d=(a[0]*r[0]+a[1]*r[1]+a[2]*r[2])*l/c;return{x:e*.5+h,y:n*.5-d,z:c,behind:c<=.02}}projectCSS(t,e,n){return this.project(t,e,n)}eyeTransition(t,e,n){if(!(e>.01)){this.pos[1]=t+e;return}let s=.6,r=.35,o=Math.min(1,Math.max(0,n/s)),a=1-Math.pow(1-o,3),c=r+(e-r)*a;o<.35&&(c-=Math.sin(o/.35*Math.PI)*.015),this.pos[1]=t+c}};qs();var fa=class{constructor(){this.list=[]}add(t,e,n,s,r=a=>a,o=null){let a=t[e];if(s<=0)return t[e]=n,o&&o(),null;let c={obj:t,key:e,from:a,to:n,dur:s,t:0,ease:r,onDone:o};return this.list.push(c),c}remove(t){let e=this.list.indexOf(t);e>=0&&this.list.splice(e,1)}cancel(t,e){this.list=this.list.filter(n=>!(n.obj===t&&n.key===e))}update(t){for(let e=this.list.length-1;e>=0;e--){let n=this.list[e];n.t+=t;let s=Math.min(1,n.t/n.dur);n.obj[n.key]=n.from+(n.to-n.from)*n.ease(s),s>=1&&(this.list.splice(e,1),n.onDone&&n.onDone())}}clear(){this.list.length=0}},$r=(i,t,e)=>i<t?t:i>e?e:i,ti=i=>$r(i,0,1),i0=(i,t,e)=>i+(t-i)*e,Jr=(i,t,e,n)=>i0(i,t,1-Math.exp(-e*n));var s0=new Map;function nn(i,t){let e=s0.get(i);if(e)for(let n of e)try{n(t)}catch(s){console.error("[bus]",i,s)}}var sn={ENTER:"audio:enter",BUBBLE:"audio:bubble",BUZZ:"audio:buzz",TYPING:"audio:typing",SEND:"audio:send",PHONE_DOWN:"audio:phoneDown",TITLE:"audio:title",ORB:"audio:orb"};qs();var r0="act3",o0=0,pa=[];function kl(){try{return window.parent&&window.parent!==window}catch{return!1}}function zl(i,t={}){let e={v:1,type:i,act:r0,seq:++o0,payload:t};if(pa.push({t:performance.now(),type:i,payload:t}),pa.length>120&&pa.shift(),!kl())return hn.hud&&console.log("[msg:local]",i,t),!1;try{return window.parent.postMessage(e,"*"),!0}catch(n){return console.warn("[msg] postMessage \u5931\u8D25",n),!1}}var Vd=i=>zl("ready",{assetBytes:i}),Wd=i=>zl("progress",{p:Math.max(0,Math.min(1,i))}),Hl=i=>zl("input",{locked:!!i});function Xd(i){window.addEventListener("message",t=>{let e=t.data;!e||e.v!==1||typeof e.type!="string"||i(e.type,e.payload||{})})}function Gl(){return pa.slice()}function qd(){window.__act3Messages=Gl}var c0=`#version 300 es
precision highp float;
layout(location=0) in vec3 aPos;
layout(location=1) in uvec4 aPacked;
layout(location=2) in float aRand;
uniform vec3 uEye,uRight,uUp,uFwd;
uniform mat4 uModel;
uniform float uFocal,uW,uH,uSizeMul,uDpr,uTime,uDrift,uWind,uDebug;
uniform float uFogOn,uFogDist,uFogMax,uDissolve;
uniform float uSizeScale;
uniform float uDetail;
uniform float uDotRatio;
// \u9F20\u6807\u6270\u52A8\uFF1A\u6BCF\u69FD (\u5C4F\u5E55px x, \u5C4F\u5E55px y, \u534A\u5F84px, \u5E74\u9F84s) + \u632F\u5E45 + \u5212\u52A8\u65B9\u5411\uFF1B\u53EA\u5728\u6807\u9898\u9636\u6BB5\u4F20\u5165
uniform vec4 uPokes[6];
uniform float uPokeAmp[6];
uniform vec2 uPokeDir[6];
uniform int uPokeCount;
out vec3 vCol;
out float vFog;
out float vFade;
const float LNLO = -7.824046, LNSC = 5.703782;
void main(){
  vec3 p = (uModel * vec4(aPos, 1.0)).xyz;
  vec3 col = vec3(aPacked.rgb) / 255.0;
  uint pak = aPacked.a;
  bool foliage = (pak & 128u) != 0u;
  if (uDebug > 0.5 && foliage) col = vec3(1.0, 0.0, 1.0);
  float t = float(pak & 127u) / 126.0;
  float scale = exp(LNLO + t * LNSC);
  float ph = fract(sin(dot(aPos, vec3(12.9898, 78.233, 37.719))) * 43758.5453) * 6.2831;
  // \u5168\u5C40\u5FAE\u6F02\u79FB\uFF08\u70B9\u4E91\u547C\u5438\uFF09
  p += uDrift * 0.010 * vec3(sin(uTime * 0.7 + ph), sin(uTime * 0.9 + ph * 1.7) * 0.6, sin(uTime * 1.1 + ph * 2.3));
  float ochre = smoothstep(.015,.095,col.g-col.b) * smoothstep(.53,.78,col.g/max(col.r,.01));
  float leaf = smoothstep(.92,2.05,p.y) * max(.8*float(foliage),ochre) * (1.-smoothstep(.060,.115,scale));
  if (leaf*uWind > .001) {
    float front = dot(p.xz,vec2(.86,.50));
    float wave = sin(front*1.35-uTime*1.72+ph*.09);
    float gust = leaf * (.10 + .90*pow(.5+.5*sin(front*.55-uTime*.78),4.));
    p.xz += uWind * 0.045 * wave * gust * vec2(0.55, 0.83);
    p.y  += uWind * 0.022 * wave * gust;
  }
  // \u624B\u673A\u7C92\u5B50\u6EB6\u89E3\uFF1A\u6574\u4F53\u4E0A\u98D8 + \u5411\u5916\u6563\u5F00\uFF0C\u5C3A\u5BF8\u8870\u51CF
  float fade = 1.0;
  if (uDissolve > 0.0) {
    float d = uDissolve;
    vec3 dir = normalize(vec3(sin(aRand * 6.2831) * 0.8, 1.0, cos(aRand * 6.2831 * 1.7) * 0.6));
    p += dir * (d * 0.70) * (0.35 + aRand * 0.65);
    p.y += d * d * 0.25;
    fade = clamp(1.0 - d * 1.05, 0.0, 1.0);
    scale *= (1.0 - d * 0.80);
  }
  vec3 q = p - uEye;
  float z = dot(q, uFwd);
  if (z <= 0.05) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); gl_PointSize = 0.0; return; }
  vec2 scr = vec2(uFocal * dot(q, uRight) / z, uFocal * dot(q, uUp) / z);
  gl_Position = vec4(scr.x / (uW * 0.5), scr.y / (uH * 0.5), clamp((z - 0.10) / 239.9 * 2.0 - 1.0, -1.0, 1.0), 1.0);
  // \u70B9\u5F84\u89C4\u5219\uFF08\u4E0E act2 \u7EDF\u4E00\u7684"\u9053\u5177\u6E05\u6670\u5EA6"\u7B97\u6CD5\uFF09\uFF1A
  //   uDotRatio > 0  \u2192 \u4E0A\u754C = \u5C4F\u5E55\u6295\u5F71\u95F4\u8DDD \xD7 dotRatio\uFF08\u8FDC\u8FD1\u8DDD\u79BB\u90FD\u4E0D\u7CCA\uFF0C\u624B\u673A/\u5145\u7535\u5B9D 1.35\uFF09
  //   uDotRatio = 0  \u2192 \u6574\u573A\u666F\u65E7\u89C4\u5219\uFF08clamp(2.6\xD7\u6295\u5F71, 1, 8)\uFF09\uFF0C\u7B2C\u4E09\u5E55\u8857\u666F\u7EE7\u7EED\u7528
  float projSpan = uFocal * scale / z;
  float sizePx;
  if (uDotRatio > 0.0) {
    sizePx = clamp(projSpan * 3.0, projSpan * 1.1, projSpan * uDotRatio);
  } else {
    sizePx = clamp(uFocal * scale * 2.6 / z, 1.0, 8.0);
    sizePx *= mix(1.0,mix(.88,1.02,smoothstep(2.5,7.5,z)),uDetail);
  }
  gl_PointSize = sizePx * uSizeMul * uDpr * uSizeScale;
  // \u9F20\u6807\u6270\u52A8\uFF1A\u5149\u6807\u5212\u8FC7\u7684\u4E00\u5C0F\u7247\u53F6\u5B50\u88AB\u8F7B\u8F7B\u5E26\u8D70\u3001\u518D\u6162\u6162\u8361\u56DE\u539F\u4F4D\u3002
  // \u76F8\u4F4D\u6CBF\u8F68\u8FF9\u63A8\u8FDB\uFF08\u50CF\u7528\u7EC6\u68CD\u753B\u51FA\u4E00\u9053\u6CE2\uFF09\uFF0C\u8870\u51CF\u6162\u3001\u632F\u5E45\u5C0F\uFF0C\u4E0D\u662F\u7206\u70B9\u5F0F\u5F39\u8DF3\u3002
  if (uPokeCount > 0) {
    vec2 sp = vec2(uW * 0.5 + scr.x, uH * 0.5 - scr.y);
    float loose = mix(0.08, 1.0, float(foliage));
    vec2 push = vec2(0.0);
    float swell = 0.0;
    for (int i = 0; i < 6; i++) {
      if (i >= uPokeCount) break;
      vec4 pk = uPokes[i];
      vec2 d = sp - pk.xy;
      float dist = length(d);
      float fall = exp(-dist * dist / (2.0 * pk.z * pk.z));
      if (fall < 0.004) continue;
      float env = exp(-pk.w * 1.55);
      float phase = dist * 0.075 + ph * 0.28;
      float osc = sin(pk.w * 4.6 + phase);
      vec2 drag = uPokeDir[i];
      vec2 inward = dist > 0.5 ? -d / dist : vec2(0.0);
      vec2 pull = drag * 0.86 + inward * 0.22;
      float pl = length(pull);
      pull = pl > 1e-4 ? pull / pl : drag;
      float a = uPokeAmp[i] * fall * env * osc * loose;
      push += pull * a * 27.0;
      swell += abs(a);
    }
    gl_Position.xy += push * 2.0 / vec2(uW, uH);
    gl_PointSize *= clamp(1.0 + 0.14 * swell, 0.65, 1.35);
  }
  vCol = col;
  vFog = uFogOn * clamp((1.0 - exp(-z / uFogDist)) * 1.25, 0.0, uFogMax);
  vFade = fade;
}`,l0=`#version 300 es
precision highp float;
in vec3 vCol;
in float vFog;
in float vFade;
uniform vec3 uFogColor;
uniform float uNearContrast, uNearSat, uDebug;
out vec4 o;
const vec3 LUMA = vec3(0.2126, 0.7152, 0.0722);
void main(){
  if (vFade <= 0.001) discard;
  vec3 c = vCol;
  // \u5927\u6C14\u6563\u5C04\uFF1A\u8FDC \u2192 \u53D8\u6DE1/\u53D8\u4EAE/\u504F\u51B7
  c = mix(c, uFogColor, vFog);
  // \u8FD1\u666F\u5BF9\u6BD4\u56DE\u6536\uFF08lead\uFF1A10\u201315%\uFF09\uFF0C\u96FE\u6743\u91CD\u8D8A\u4F4E\u8D8A\u5F3A
  float near = 1.0 - vFog;
  c = c + (c - 0.5) * uNearContrast * near;
  float l = dot(c, LUMA);
  c = mix(vec3(l), c, 1.0 + uNearSat * near);
  o = vec4(clamp(c, 0.0, 1.0), 1.0);
}`,Ys=class i{constructor(t,e){this.gl=t,this.count=e.count,this.isPhone=!!e.isPhone,this.vao=t.createVertexArray(),this.buf=t.createBuffer(),t.bindVertexArray(this.vao),t.bindBuffer(t.ARRAY_BUFFER,this.buf),t.bufferData(t.ARRAY_BUFFER,e.buffer,t.STATIC_DRAW),t.enableVertexAttribArray(0),t.vertexAttribPointer(0,3,t.FLOAT,!1,16,0),t.enableVertexAttribArray(1),t.vertexAttribIPointer(1,4,t.UNSIGNED_BYTE,16,12),this.isPhone&&e.rand?(this.randBuf=t.createBuffer(),t.bindBuffer(t.ARRAY_BUFFER,this.randBuf),t.bufferData(t.ARRAY_BUFFER,e.rand,t.STATIC_DRAW),t.enableVertexAttribArray(2),t.vertexAttribPointer(2,1,t.FLOAT,!1,0,0)):(t.disableVertexAttribArray(2),t.vertexAttrib1f(2,.5)),t.bindVertexArray(null),this.prog=null}static createProgram(t){if(i._prog)return i._prog;let e=$e(t,c0,l0),n=Je(t,e,["uEye","uRight","uUp","uFwd","uModel","uFocal","uW","uH","uSizeMul","uDpr","uTime","uDrift","uWind","uDebug","uFogOn","uFogDist","uFogMax","uFogColor","uNearContrast","uNearSat","uDissolve","uSizeScale","uDotRatio","uDetail","uPokes","uPokeAmp","uPokeDir","uPokeCount"]);return i._prog=e,i._u=n,e}draw(t){let e=this.gl,n=i.createProgram(e),s=i._u;e.useProgram(n);let{camera:r,W:o,H:a,look:c,time:l,dpr:h,sizeMul:d,fogOn:u}=t,{right:f,up:m,fwd:y}=r.basis(),p=r.focal(a);e.uniform3fv(s.uEye,r.pos),e.uniform3fv(s.uRight,f),e.uniform3fv(s.uUp,m),e.uniform3fv(s.uFwd,y),e.uniform1f(s.uFocal,p),e.uniform1f(s.uW,o),e.uniform1f(s.uH,a),e.uniform1f(s.uSizeMul,d),e.uniform1f(s.uDpr,h),e.uniform1f(s.uTime,l),e.uniform1f(s.uDrift,t.drift??1),e.uniform1f(s.uWind,t.wind??1.5),e.uniform1f(s.uDebug,0),e.uniform1f(s.uFogOn,u?1:0),e.uniform1f(s.uFogDist,c.fogDist),e.uniform1f(s.uFogMax,c.fogMax),e.uniform3fv(s.uFogColor,c.fogColor),e.uniform1f(s.uNearContrast,c.nearContrast),e.uniform1f(s.uNearSat,c.nearSat),e.uniformMatrix4fv(s.uModel,!1,t.model||h0),e.uniform1f(s.uDissolve,t.dissolve||0),e.uniform1f(s.uSizeScale,t.sizeScale??1),e.uniform1f(s.uDetail,this.isPhone?0:t.detail??1),e.uniform1f(s.uDotRatio,t.dotRatio??0);let g=t.pokes;g&&g.n>0?(e.uniform4fv(s.uPokes,g.xyra),e.uniform1fv(s.uPokeAmp,g.amp),e.uniform2fv(s.uPokeDir,g.dir),e.uniform1i(s.uPokeCount,g.n|0)):e.uniform1i(s.uPokeCount,0),e.bindVertexArray(this.vao),e.drawArrays(e.POINTS,0,this.count),e.bindVertexArray(null)}},h0=new Float32Array([1,0,0,0,0,1,0,0,0,0,1,0,0,0,0,1]);function Yd(i){return{buffer:i,count:Math.floor(i.byteLength/16)}}function ma(i){let t=(Math.log(Math.max(4e-4,i))-Math.log(4e-4))/Math.log(300);return Math.max(1,Math.min(127,Math.round(t*126)))}var u0=`#version 300 es
precision highp float;
layout(location=0) in vec2 aPos;
layout(location=1) in vec2 aUv;
out vec2 vUv;
void main(){ vUv = aUv; gl_Position = vec4(aPos, 0.9999, 1.0); }`,d0=`#version 300 es
precision highp float;
in vec2 vUv;
out vec4 o;
uniform vec3 uRight, uUp, uFwd, uSunDir;
uniform vec3 uHorizon, uZenith, uCool, uSunCol;
uniform float uW, uH, uFocal, uTime, uSunDisc;

float hash(vec2 p){ return fract(sin(dot(p, vec2(41.31, 289.17))) * 43758.5453); }
float noise(vec2 p){
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1,0)), f.x),
             mix(hash(i + vec2(0,1)), hash(i + vec2(1,1)), f.x), f.y);
}
float fbm(vec2 p){
  float v = 0.0, a = 0.5;
  for (int i = 0; i < 4; i++){ v += a * noise(p); p *= 2.03; a *= 0.5; }
  return v;
}
void main(){
  vec2 ndc = vUv * 2.0 - 1.0;
  float tanH = (uH * 0.5) / uFocal;
  vec3 d = normalize(uRight * ndc.x * (uW / uH) * tanH + uUp * ndc.y * tanH + uFwd);
  float el = clamp(d.y, -1.0, 1.0);
  float g = pow(clamp(el, 0.0, 1.0), 0.55);
  vec3 c = mix(uHorizon, uZenith, g);
  // \u5929\u9876\u8F7B\u51B7\uFF08\u5F88\u8F7B\uFF1A\u8D8A\u9760\u4E0A\u8D8A\u591A\uFF0C\u6700\u591A 28%\uFF09
  c = mix(c, uCool, smoothstep(0.30, 0.95, el) * 0.28);
  // \u5730\u5E73\u7EBF\u4EE5\u4E0B\uFF1A\u6696\u7070\u96FE\uFF0C\u4E0D\u8981\u9ED1
  c = mix(c, vec3(105.,83.,71.) / 255., 1. - smoothstep(-.17,.018,el));
  // \u4F4E\u9891\u4E91\uFF08\u6781\u8F7B\u7684\u660E\u6697\uFF0C\u907F\u514D"\u5EC9\u4EF7\u7EAF\u6E10\u53D8"\uFF09
  float n = fbm(d.xz * 2.6 + vec2(d.y * 1.7) + uTime * 0.004);
  c *= 0.965 + n * 0.07;
  // \u592A\u9633
  float s = max(dot(d, uSunDir), 0.0);
  c += uSunCol * pow(s, 900.0) * uSunDisc;
  c += uSunCol * pow(s, 22.0) * 0.13;
  o = vec4(clamp(c, 0.0, 1.0), 1.0);
}`,Kd={pale:{horizon:[.93,.885,.83],zenith:[.735,.78,.855],cool:[.61,.675,.795],sunCol:[1,.905,.735]},paledusk:{horizon:[.945,.835,.715],zenith:[.72,.75,.815],cool:[.58,.645,.76],sunCol:[1,.865,.665]},dusk:{horizon:[.93,.69,.49],zenith:[.43,.49,.62],cool:[.39,.455,.59],sunCol:[1,.75,.45]},day:{horizon:[.76,.815,.875],zenith:[.385,.545,.755],cool:[.32,.49,.75],sunCol:[1,.965,.9]}},ga=class{constructor(t,e){this.gl=t,this.vao=e,this.prog=$e(t,u0,d0),this.u=Je(t,this.prog,["uRight","uUp","uFwd","uSunDir","uHorizon","uZenith","uCool","uSunCol","uW","uH","uFocal","uTime","uSunDisc"]),this.palette="pale",this.sunDir=[-.62,.35,-.7],this.sunDisc=1.6}setPalette(t){Kd[t]&&(this.palette=t)}draw({camera:t,W:e,H:n,time:s}){let r=this.gl,o=this.u,{right:a,up:c,fwd:l}=t.basis(),h=Kd[this.palette],d=Math.hypot(...this.sunDir)||1;r.useProgram(this.prog),r.uniform3fv(o.uRight,a),r.uniform3fv(o.uUp,c),r.uniform3fv(o.uFwd,l),r.uniform3fv(o.uSunDir,this.sunDir.map(u=>u/d)),r.uniform3fv(o.uHorizon,h.horizon),r.uniform3fv(o.uZenith,h.zenith),r.uniform3fv(o.uCool,h.cool),r.uniform3fv(o.uSunCol,h.sunCol),r.uniform1f(o.uW,e),r.uniform1f(o.uH,n),r.uniform1f(o.uFocal,t.focal(n)),r.uniform1f(o.uTime,s),r.uniform1f(o.uSunDisc,this.sunDisc),Ne(r,this.vao)}};var xa=class{constructor(t){this.gl=t,this.atlasSize=1024,this.canvas=document.createElement("canvas"),this.canvas.width=this.atlasSize,this.canvas.height=this.atlasSize,this.ctx=this.canvas.getContext("2d"),this.tex=t.createTexture(),t.bindTexture(t.TEXTURE_2D,this.tex),t.texImage2D(t.TEXTURE_2D,0,t.RGBA,this.atlasSize,this.atlasSize,0,t.RGBA,t.UNSIGNED_BYTE,null),t.texParameteri(t.TEXTURE_2D,t.TEXTURE_MIN_FILTER,t.LINEAR),t.texParameteri(t.TEXTURE_2D,t.TEXTURE_MAG_FILTER,t.LINEAR),t.texParameteri(t.TEXTURE_2D,t.TEXTURE_WRAP_S,t.CLAMP_TO_EDGE),t.texParameteri(t.TEXTURE_2D,t.TEXTURE_WRAP_T,t.CLAMP_TO_EDGE),this.items=[],this._slotX=0,this._slotY=0,this._slotRowH=0}set(t,e){let n=this.items.find(o=>o.id===t);n||(n={id:t,slot:null,dirty:!0,lastQuad:null},this.items.push(n)),n.spec=e,e.rebuild&&(n.dirty=!0);let s=e.quad,r=n.lastQuad;if(!r)n.dirty=!0;else{let o=0;for(let a=0;a<4;a++)o=Math.max(o,Math.hypot(s[a][0]-r[a][0],s[a][1]-r[a][1]));o>1.5&&(n.dirty=!0)}n.quad=s,n.size=e.size}remove(t){let e=this.items.findIndex(n=>n.id===t);e>=0&&this.items.splice(e,1)}clear(){this.items.length=0}_alloc(t,e){t=Math.min(this.atlasSize,Math.ceil(t)+2),e=Math.min(this.atlasSize,Math.ceil(e)+2),this._slotX+t>this.atlasSize&&(this._slotX=0,this._slotY+=this._slotRowH+2,this._slotRowH=0),this._slotY+e>this.atlasSize&&(this._slotX=0,this._slotY=0,this._slotRowH=0);let n={x:this._slotX,y:this._slotY,w:t,h:e};return this._slotX+=t+2,this._slotRowH=Math.max(this._slotRowH,e),n}prepare(){let t=this.gl,e=!1;for(let n of this.items){if(!n.spec||!n.spec.draw||!n.size)continue;let s=n.spec.scale||1,r=Math.round(n.size[0]*s),o=Math.round(n.size[1]*s);if((!n.slot||n.slot.w<r+2||n.slot.h<o+2)&&(n.slot=this._alloc(r,o),n.dirty=!0),!n.dirty)continue;let a=n.slot,c=this.ctx;c.save(),c.setTransform(1,0,0,1,0,0),c.clearRect(a.x,a.y,a.w,a.h),c.translate(a.x+1,a.y+1),n.spec.draw(c,r,o,s),c.restore(),n.dirty=!1,n.lastQuad=n.quad,e=!0}return e&&(t.bindTexture(t.TEXTURE_2D,this.tex),t.pixelStorei(t.UNPACK_FLIP_Y_WEBGL,!1),t.texImage2D(t.TEXTURE_2D,0,t.RGBA,t.RGBA,t.UNSIGNED_BYTE,this.canvas)),this.items}};var hi=`#version 300 es
precision highp float;
layout(location=0) in vec2 aPos;
layout(location=1) in vec2 aUv;
out vec2 vUv;
void main(){ vUv = aUv; gl_Position = vec4(aPos, 0.0, 1.0); }`,f0=`#version 300 es
precision highp float;
in vec2 vUv;
out vec4 o;
uniform sampler2D tColor, tDepth;
uniform vec2 uTexel;          // 1/\u5168\u5206\u8FA8\u7387
uniform float uFocus, uFar, uStrength, uMaxCoc;
float zOf(float d){ return d >= 0.99999 ? 900.0 : d * uFar + 0.1; }
void main(){
  vec2 t = uTexel;
  vec2 uv0 = vUv + vec2(-t.x, -t.y), uv1 = vUv + vec2(t.x, -t.y);
  vec2 uv2 = vUv + vec2(-t.x,  t.y), uv3 = vUv + vec2(t.x,  t.y);
  vec3 c = 0.25 * (texture(tColor, uv0).rgb + texture(tColor, uv1).rgb
                 + texture(tColor, uv2).rgb + texture(tColor, uv3).rgb);
  // \u56DB\u4E2A\u6DF1\u5EA6\u53D6\u6700\u8FD1\u7684\u4E00\u5C42\uFF1A\u8F6E\u5ED3\u4E0A\u8BA9\u524D\u666F\u8D62\uFF0CCoC \u4E0D\u4F1A\u88AB\u80CC\u540E\u7684\u8FDC\u5904\u7A00\u91CA
  float d = min(min(texture(tDepth, uv0).r, texture(tDepth, uv1).r),
                min(texture(tDepth, uv2).r, texture(tDepth, uv3).r));
  float z = zOf(d);
  float cocD = uStrength * abs(z - uFocus) / max(z, 0.05);   // \u76F4\u5F84\uFF08\u5360\u753B\u9762\u9AD8\uFF09
  float r = 0.5 * min(cocD, uMaxCoc);                        // \u534A\u5F84\uFF08\u5360\u753B\u9762\u9AD8\uFF09
  o = vec4(c, z < uFocus ? -r : r);
}`,p0=`#version 300 es
precision highp float;
in vec2 vUv;
out vec4 o;
uniform sampler2D tSrc;
uniform vec2 uTexel;          // 1/1/4 \u5206\u8FA8\u7387
void main(){
  vec2 t = uTexel * 2.0;      // \xB12 \u4E2A 1/4 \u50CF\u7D20 = \xB14 \u534A\u50CF\u7D20 = \xB18 \u5168\u5206\u8FA8\u7387\u50CF\u7D20
  float m = 0.0;
  vec4 s;
  s = texture(tSrc, vUv);                     m = max(m, -min(s.a, 0.0));
  s = texture(tSrc, vUv + vec2(t.x, 0.0));    m = max(m, -min(s.a, 0.0));
  s = texture(tSrc, vUv - vec2(t.x, 0.0));    m = max(m, -min(s.a, 0.0));
  s = texture(tSrc, vUv + vec2(0.0, t.y));    m = max(m, -min(s.a, 0.0));
  s = texture(tSrc, vUv - vec2(0.0, t.y));    m = max(m, -min(s.a, 0.0));
  o = vec4(m, 0.0, 0.0, 1.0);
}`,m0=`#version 300 es
precision highp float;
in vec2 vUv;
out vec4 o;
uniform sampler2D tSrc;
uniform vec2 uDir;            // texel * \u65B9\u5411 * step
void main(){
  vec4 c  = texture(tSrc, vUv) * 0.227027;
  c += (texture(tSrc, vUv + uDir * 1.384615) + texture(tSrc, vUv - uDir * 1.384615)) * 0.316216;
  c += (texture(tSrc, vUv + uDir * 3.230769) + texture(tSrc, vUv - uDir * 3.230769)) * 0.070270;
  o = c;
}`,g0=`#version 300 es
precision highp float;
in vec2 vUv;
out vec4 o;
uniform sampler2D tSrc, tBlur, tNear;
uniform vec2 uTexel;          // 1/\u534A\u5206\u8FA8\u7387
uniform float uH;             // \u5168\u5206\u8FA8\u7387\u9AD8\uFF08px\uFF09
uniform float uMaxCoc;        // \u534A\u5F84\u4E0A\u9650\uFF08\u5360\u753B\u9762\u9AD8\uFF09
uniform float uScale;         // \u534A\u5F84\u500D\u7387\uFF08\u8C03\u8BD5\uFF09
uniform float uHex;           // \u516D\u8FB9\u5F62\u5149\u5708\u5F3A\u5EA6 0..1
#define TAPS 16
void main(){
  vec4 c0 = texture(tSrc, vUv);
  float rOwn = abs(c0.a);
  float nearD = texture(tNear, vUv).r;
  float rEff = min(max(rOwn, nearD * 0.8), uMaxCoc) * uScale;
  float rPx = rEff * uH * 0.5;                   // \u534A\u5206\u8FA8\u7387\u50CF\u7D20\u534A\u5F84
  if (rPx < 0.75) { o = vec4(c0.rgb, 1.0); return; }   // \u8DB3\u591F\u6E05\u6670\uFF1A\u4E0D\u91C7\u3001\u4E0D\u7CCA
  float wb = smoothstep(0.6, 1.8, rPx);          // \u5927\u534A\u5F84\u65F6\u7528 \u2462 \u7684\u5E95\u5EA7\u586B\u7F1D
  vec3 cB = mix(c0.rgb, texture(tBlur, vUv).rgb, wb);
  vec3 sum = cB * 0.30;
  float wsum = 0.30;
  const float sector = 1.04719755;
  for (int i = 0; i < TAPS; i++){
    float fi = float(i) + 0.5;
    float a = fi * 2.39996323 + 0.35;            // \u56FA\u5B9A\u9EC4\u91D1\u89D2\u87BA\u65CB\uFF1A\u4E0D\u968F\u5E27\u65CB\u8F6C \u2192 \u65E0\u9010\u5E27\u95EA\u70C1
    float r = sqrt(fi / float(TAPS));
    r *= mix(1.0, 1.0 / cos(mod(a, sector) - sector * 0.5), uHex);
    vec2 off = vec2(cos(a), sin(a)) * r * rPx * uTexel;
    vec2 uv = clamp(vUv + off, vec2(0.0), vec2(1.0));
    vec4 s = texture(tSrc, uv);
    float diff = abs(s.a) - rOwn;                // >0\uFF1A\u6837\u672C\u6BD4\u4E2D\u5FC3\u66F4\u865A\uFF08\u66F4\u9760\u524D\u6216\u66F4\u9760\u540E\uFF09
    float w = diff >= 0.0 ? 1.0 : clamp(1.0 + diff / (rOwn * 0.55 + 0.6), 0.0, 1.0);
    if (w > 0.0) {
      vec3 c = wb > 0.02 ? mix(s.rgb, texture(tBlur, uv).rgb, wb) : s.rgb;
      sum += c * w;
      wsum += w;
    }
  }
  o = vec4(sum / max(wsum, 1e-3), 1.0);
}`,x0=`#version 300 es
precision highp float;
in vec2 vUv;
out vec4 o;
uniform sampler2D tSrc;
uniform vec2 uTexel;
uniform float uRadius;
uniform float uBoost;
void main(){
  vec3 c = vec3(0.0);
  float wsum = 0.0;
  for (int i = 0; i < 9; i++){
    float fi = float(i) + 0.5;
    float a = fi * 2.39996323;
    float r = sqrt(fi / 9.0) * uRadius;
    vec3 s = texture(tSrc, vUv + vec2(cos(a), sin(a)) * r * uTexel).rgb;
    float l = dot(s, vec3(0.2126, 0.7152, 0.0722));
    c += s * (1.0 + uBoost * smoothstep(0.58, 1.0, l));
    wsum += 1.0;
  }
  o = vec4(c / max(wsum, 1.0), 1.0);
}`,_0=`#version 300 es
precision highp float;
in vec2 vUv;
out vec4 o;
uniform sampler2D tColor, tDepth;
uniform vec2 uSceneSize;
uniform vec2 uTexel;
uniform float uFocus, uStrength, uMaxCoc, uFrame, uFar;
#define TAPS 18
float zOf(float d){ return d >= 0.99999 ? 900.0 : d * uFar + 0.1; }
// thin-lens CoC: S*|z-f|/(z*max(f,0.1)); the old max(z,.25) saturated in the far field,
// so at f=8.5 a 2m object and a 240m object blurred equally and the background could not read as sharp.
float cocOf(float z){ return clamp(uStrength * abs(z - uFocus) / max(z * max(uFocus, 0.1), 1e-3), 0.0, uMaxCoc); }
void main(){
  float d = texture(tDepth, vUv).r;
  float z = zOf(d);
  float radiusPx = cocOf(z) * uSceneSize.y * 0.5;   // \u534A\u5206\u8FA8\u7387\u50CF\u7D20\u534A\u5F84
  vec3 center = texture(tColor, vUv).rgb;
  if (radiusPx < 0.5){ o = vec4(center, 1.0); return; }
  vec3 sum = center;
  float wsum = 1.0;
  const float sector = 1.04719755;                  // \u516D\u8FB9\u5F62\u5149\u5708\uFF0860\xB0 \u4E00\u6BB5\uFF09
  for (int i = 0; i < TAPS; i++){
    float fi = float(i) + 0.5;
    float a = fi * 2.39996323 + uFrame * 0.618;     // \u9010\u5E27\u7F13\u6162\u65CB\u8F6C\uFF0C\u62B9\u6389\u89C4\u5219\u6761\u7EB9
    float r = sqrt(fi / float(TAPS)) * radiusPx;
    r *= 1.0 / cos(mod(a, sector) - sector * 0.5);
    vec2 off = vec2(cos(a), sin(a)) * r * 2.0 * uTexel;
    sum += texture(tColor, clamp(vUv + off, vec2(0.0), vec2(1.0))).rgb;
    wsum += 1.0;
  }
  o = vec4(sum / wsum, 1.0);
}`,y0=`#version 300 es
precision highp float;
in vec2 vUv;
out vec4 o;
uniform sampler2D tSrc;
uniform vec2 uTexel;
uniform float uThreshold, uKnee, uStrength;
void main(){
  vec2 h = uTexel * 0.75;
  vec3 c = texture(tSrc, vUv + vec2(-h.x, -h.y)).rgb
         + texture(tSrc, vUv + vec2( h.x, -h.y)).rgb
         + texture(tSrc, vUv + vec2(-h.x,  h.y)).rgb
         + texture(tSrc, vUv + vec2( h.x,  h.y)).rgb;
  c *= 0.25;
  float lum = dot(c, vec3(0.2126, 0.7152, 0.0722));
  float w = smoothstep(uThreshold, uThreshold + max(uKnee, 1e-4), lum);
  o = vec4(c * w * uStrength, 1.0);
}`,v0=`#version 300 es
precision highp float;
in vec2 vUv;
out vec4 o;
uniform sampler2D tSrc;
uniform vec2 uDir;
void main(){
  vec3 c  = texture(tSrc, vUv).rgb * 0.227027;
  c += (texture(tSrc, vUv + uDir * 1.384615).rgb + texture(tSrc, vUv - uDir * 1.384615).rgb) * 0.316216;
  c += (texture(tSrc, vUv + uDir * 3.230769).rgb + texture(tSrc, vUv - uDir * 3.230769).rgb) * 0.070270;
  o = vec4(c, 1.0);
}`,M0=`#version 300 es
precision highp float;
in vec2 vUv;
out vec4 o;
uniform sampler2D tSrc;
uniform vec2 uTexel;
void main(){
  vec2 h = uTexel * 0.5;
  o = vec4(0.25 * (texture(tSrc, vUv + vec2(-h.x,-h.y)).rgb + texture(tSrc, vUv + vec2(h.x,-h.y)).rgb
                 + texture(tSrc, vUv + vec2(-h.x, h.y)).rgb + texture(tSrc, vUv + vec2(h.x, h.y)).rgb), 1.0);
}`,b0=`#version 300 es
precision highp float;
in vec2 vUv;
out vec4 o;
uniform sampler2D tScene, tBloom, tWide, tRays, tDof, tCoc, tDepth;
uniform sampler2D tFrostBlur, tFrostMask;
uniform int uFrostN;
uniform vec4 uFrostM[24];
uniform vec4 uFrostAtlas[8];
uniform vec4 uFrostParams[8];
uniform float uFrostScale;
uniform float uFrostDebug;
uniform float uBloom, uWide, uRays;
uniform float uExposure, uLift, uContrast, uSaturation, uCurve, uGrain, uVignette, uShoulder;
uniform vec3 uWarmWhite, uWarmTint;
uniform float uWbOn;
uniform float uGreen;
uniform vec3 uWbGain;
uniform vec2 uRes;
uniform float uTime;
uniform float uFocus, uDofStrength, uMaxCoc, uFar, uDofOn, uDofGain, uDofLegacy, uDofDebug;

float hash(vec2 p){ vec3 p3 = fract(vec3(p.xyx) * 0.1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }

void main(){
  // \u5168\u5206\u8FA8\u7387\u7EC6\u8282 + \u53EA\u5728\u5931\u7126\u5904\u6DF7\u5165 DOF \u7684 1/2 \u5206\u8FA8\u7387\u7ED3\u679C\uFF08\u907F\u514D\u6574\u5C4F\u53D8\u8F6F\uFF09
  vec3 sharp = texture(tScene, vUv).rgb;
  vec3 c = sharp;
  // ?dofDebug=1\uFF1AR = sqrt(z/300)\uFF08\u8FD8\u539F z = 300R\xB2\uFF09\u3001G = 1 \u8868\u793A\u8FD1\u573A\u3001B = |CoC|\u534A\u5F84 / maxCoc
  if (uDofDebug > 0.5) {
    float dd = texture(tDepth, vUv).r;
    float zz = dd >= 0.99999 ? 900.0 : dd * uFar + 0.1;
    float aa = texture(tCoc, vUv).a;
    o = vec4(sqrt(clamp(zz / 300.0, 0.0, 1.0)), aa < 0.0 ? 1.0 : 0.0, clamp(abs(aa) / max(uMaxCoc, 1e-4), 0.0, 1.0), 1.0);
    return;
  }
  if (uDofGain > 0.001) {
    float w;
    if (uDofLegacy > 0.5) {
      // \u65E7\u5F0F\uFF1A\u6309\u5168\u5206\u8FA8\u7387\u6DF1\u5EA6\u9010\u50CF\u7D20\u7B97 CoC\uFF08\u6574\u50CF\u7D20\u8DF3\u53D8\uFF0C\u8F6E\u5ED3\u56E0\u6B64\u51FA\u73B0\u786C\u8FB9\uFF09
      float d = texture(tDepth, vUv).r;
      float z = d >= 0.99999 ? 900.0 : d * uFar + 0.1;
      float cocPx = clamp(uDofStrength * abs(z - uFocus) / max(z * max(uFocus, 0.1), 1e-3), 0.0, uMaxCoc) * uRes.y;
      w = smoothstep(1.2, 3.2, cocPx);
    } else {
      // \u65B0\u5F0F\uFF1ACoC \u53D6\u81EA\u6253\u5305\u7EB9\u7406\uFF081/2 \u5206\u8FA8\u7387 + \u53CC\u7EBF\u6027\uFF09\u2192 \u8FB9\u7F18 2px \u5185\u8FDE\u7EED\u8FC7\u6E21\uFF0C\u4E0D\u518D\u786C\u5207
      float cocR = abs(texture(tCoc, vUv).a) * uRes.y;   // \u5168\u5206\u8FA8\u7387\u50CF\u7D20\u534A\u5F84
      w = smoothstep(0.30, 1.70, cocR);
    }
    c = mix(sharp, texture(tDof, vUv).rgb, w * uDofGain);
  }
  c += (texture(tBloom, vUv).rgb + texture(tWide, vUv).rgb * uWide) * uBloom;

  // ---- \u6BDB\u73BB\u7483\uFF1A\u6A21\u7CCA\u56FE \xD7 \u5728\u5143\u7D20\u5E73\u9762\u5750\u6807\u91CC\u5149\u6805\u7684\u906E\u7F69\uFF08\u9010\u50CF\u7D20\u53CD\u6295\u5F71\uFF09----
  if (uFrostN > 0) {
    if (uFrostDebug > 0.5 && uFrostDebug < 1.5) c = vec3(0.0); // debug1 clear
    // 9-tap \u9AD8\u65AF\uFF08\u5728\u5DF2 1/2 \u4E0B\u91C7\u6837\u7684\u573A\u666F\u4E0A\uFF09\uFF1A\u4E0D\u4F9D\u8D56 _blur pass\uFF0C\u907F\u514D\u5176\u9759\u9ED8\u5931\u6548
    vec2 bt = 1.0 / uRes;
    vec3 blur = vec3(0.0);
    blur += texture(tFrostBlur, vUv + vec2(-1.0, -1.0) * bt * 24.0).rgb * 0.0625;
    blur += texture(tFrostBlur, vUv + vec2( 0.0, -1.0) * bt * 24.0).rgb * 0.125;
    blur += texture(tFrostBlur, vUv + vec2( 1.0, -1.0) * bt * 24.0).rgb * 0.0625;
    blur += texture(tFrostBlur, vUv + vec2(-1.0,  0.0) * bt * 24.0).rgb * 0.125;
    blur += texture(tFrostBlur, vUv                        ).rgb * 0.25;
    blur += texture(tFrostBlur, vUv + vec2( 1.0,  0.0) * bt * 24.0).rgb * 0.125;
    blur += texture(tFrostBlur, vUv + vec2(-1.0,  1.0) * bt * 24.0).rgb * 0.0625;
    blur += texture(tFrostBlur, vUv + vec2( 0.0,  1.0) * bt * 24.0).rgb * 0.125;
    blur += texture(tFrostBlur, vUv + vec2( 1.0,  1.0) * bt * 24.0).rgb * 0.0625;
    vec2 fcss = vec2(gl_FragCoord.x, uRes.y - gl_FragCoord.y) / uFrostScale;
    for (int i = 0; i < 8; i++) {
      if (i >= uFrostN) break;
      int base = i * 3;
      vec3 sp = vec3(fcss, 1.0);
      float px = dot(sp, uFrostM[base].xyz);
      float py = dot(sp, uFrostM[base + 1].xyz);
      float pw = dot(sp, uFrostM[base + 2].xyz);
      if (abs(pw) < 1e-6) continue;
      vec2 uv = vec2(px, py) / pw;
      vec2 ps = vec2(uFrostM[base].w, uFrostM[base + 1].w);
      uv /= ps;
      if (uFrostDebug > 3.5) { o = vec4(fcss / vec2(1440.0, 810.0), 0.0, 1.0); return; }
      if (uFrostDebug > 2.5) { o = vec4(clamp(uv.x, 0.0, 1.0), clamp(uv.y, 0.0, 1.0), 0.0, 1.0); return; }
      if (uFrostDebug > 1.5) { c = mix(c, vec3(1.0, 0.0, 0.0), 0.9); continue; }
      if (uv.x < 0.0 || uv.x > 1.0 || uv.y < 0.0 || uv.y > 1.0) continue;
      vec4 a = uFrostAtlas[i];
      float m = texture(tFrostMask, a.xy + uv * a.zw).a;
      vec4 p = uFrostParams[i];
      // p.z = gain\uFF1A\u4E9A\u514B\u529B\u677F\u201C\u88AB\u5149\u6253\u4EAE\u201D\u7684\u7A0B\u5EA6\uFF080 = \u7EAF\u6A21\u7CCA\uFF0C0.3 \u2248 \u4E00\u5C42\u6E05\u4EAE\u7684\u677F\uFF09
      vec3 glass = mix(blur, vec3(1.0, 0.985, 0.955), p.y) * (1.0 + p.z);
      if (uFrostDebug > 0.5 && uFrostDebug < 1.5) { o = vec4(m, 0.0, 0.0, 1.0); return; }
      else c = mix(c, glass, m * p.x);
    }
  }

  // \u4E01\u8FBE\u5C14\u5149\u67F1\uFF1A\u52A0\u8272\uFF1B\u4EAE\u5904\u5C11\u52A0\uFF08\u53F6\u9699/\u6697\u90E8\u66F4\u660E\u663E\uFF09
  if (uRays > 0.001) {
    vec3 rc = texture(tRays, vUv).rgb;
    float l0 = dot(c, vec3(0.2126, 0.7152, 0.0722));
    c += rc * uRays * (1.0 - clamp(l0 * 0.85, 0.0, 0.55));
  }

  // 1px @1440\xD7810 \u7684\u5C4F\u5E55\u5C3A\u5EA6\uFF1A\u5206\u8FA8\u7387\u4E0E\u50CF\u7D20\u6BD4\u53D8\u5316\u65F6\u504F\u79FB/\u67D4\u5316\u4E00\u8D77\u7F29\u653E
  vec2 px=clamp(uRes.y/810.,.55,2.)/uRes;
  c *= uExposure;
  // \u9AD8\u5149 shoulder\uFF1A>\u819D\u70B9\u7684\u4EAE\u90E8\u6307\u6570\u538B\u5230 [k, peak] \u533A\u95F4\uFF08\u6E10\u8FD1 peak=0.97\uFF0C\u4E0D\u662F 1.0\uFF09
  if (uShoulder > 0.01) {
    float m = max(max(c.r, c.g), c.b);
    float k = uShoulder;
    float peak = 0.97;
    if (m > k) {
      float x = (m - k) / max(peak - k, 1e-3);
      float mapped = k + (peak - k) * (1.0 - exp(-x));
      c *= mapped / max(m, 1e-3);
    }
  }
  // \u63D0\u4EAE\u6697\u90E8\uFF08\u6696\u767D\u65B9\u5411\u62AC\u9ED1\uFF09\uFF0C\u4FDD\u6301\u4EAE\u90E8
  c = c * (1.0 - uLift) + uLift * uWarmWhite;
  // \u6811\u51A0\u9009\u62E9\u6027\u8C03\u8272\uFF1A\u53EA\u628A"\u753B\u9762\u4E0A\u90E8 + \u9EC4\u6A59\u8272\u76F8 + \u975E\u624B\u673A\u77E9\u5F62"\u7684\u50CF\u7D20\u5F80\u7EFF\u63A8
  if (uGreen > 0.5) {
    float hd = degrees(atan(1.7320508 * (c.g - c.b), 2.0 * c.r - c.g - c.b));
    hd = mod(hd + 360.0, 360.0);
    float mUp = smoothstep(0.40, 0.80, vUv.y);
    float mHue = smoothstep(20.0, 45.0, hd) * (1.0 - smoothstep(70.0, 90.0, hd));
    float inPhone = step(520.0/1280.0, vUv.x) * step(vUv.x, 840.0/1280.0)
                  * step(0.28, vUv.y) * step(vUv.y, 0.72);
    float m = mUp * mHue * (1.0 - inPhone);
    c = vec3(c.r * (1.0 - 0.10 * m), c.g * (1.0 + 0.18 * m), c.b * (1.0 - 0.02 * m));
  }
  // WB: luminance-preserving channel gain (re-normalise to original luma)
  if (uWbOn > 0.5) {
    const vec3 LUMA = vec3(0.2126, 0.7152, 0.0722);
    float l0 = dot(c, LUMA);
    vec3 cc = max(c * uWbGain, 0.0);
    float l1 = dot(cc, LUMA);
    cc *= (l0 / max(l1, 1e-4));
    float m = max(max(c.r, c.g), c.b);
    cc = mix(cc, c, smoothstep(0.72, 0.95, m) * 0.6);
    c = cc;
  }
  // \u4F4E\u5BF9\u6BD4
  c = (c - 0.5) * uContrast + 0.5;
  // \u4F4E\u9971\u548C
  float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
  c = mix(vec3(l), c, uSaturation);
  // \u6696\u767D\u504F\u79FB
  c += uWarmTint;
  // \u80F6\u7247 S \u66F2\u7EBF\uFF08\u53EA\u538B\u4E2D\u95F4\u8C03/\u6697\u90E8\uFF0C\u4EAE\u90E8\u4E0D\u52A8\uFF09
  c = c - uCurve * c * (1.0 - c) * (1.0 - c);
  // \u9897\u7C92
  vec2 g = vUv * uRes;
  float n = hash(g + fract(uTime) * 61.7) - 0.5;
  c += n * uGrain;
  // \u6697\u89D2
  vec2 d = vUv - 0.5;
  float r = length(d * vec2(1.05, 0.95)) * 1.42;
  c *= 1.0 - uVignette * pow(clamp(r - 0.42, 0.0, 1.0), 1.7);
  o = vec4(clamp(c, 0.0, 1.0), 1.0);
}`,Vl=240;function S0(i,t){let e=[],n=[];for(let r=0;r<4;r++){let[o,a]=i[r],[c,l]=t[r];e.push([o,a,1,0,0,0,-o*c,-a*c]),n.push(c),e.push([0,0,0,o,a,1,-o*l,-a*l]),n.push(l)}let s=8;for(let r=0;r<s;r++){let o=r;for(let c=r+1;c<s;c++)Math.abs(e[c][r])>Math.abs(e[o][r])&&(o=c);[e[r],e[o]]=[e[o],e[r]],[n[r],n[o]]=[n[o],n[r]];let a=e[r][r];if(Math.abs(a)<1e-12)return null;for(let c=r;c<s;c++)e[r][c]/=a;n[r]/=a;for(let c=0;c<s;c++){if(c===r)continue;let l=e[c][r];if(l){for(let h=r;h<s;h++)e[c][h]-=l*e[r][h];n[c]-=l*n[r]}}}return[n[0],n[1],n[2],n[3],n[4],n[5],n[6],n[7],1]}function T0(i){let t=i[0],e=i[1],n=i[2],s=i[3],r=i[4],o=i[5],a=i[6],c=i[7],l=i[8],h=r*l-o*c,d=-(s*l-o*a),u=s*c-r*a,f=t*h+e*d+n*u;if(Math.abs(f)<1e-12)return null;let m=1/f;return[h*m,-(e*l-n*c)*m,(e*o-n*r)*m,d*m,(t*l-n*a)*m,-(t*o-n*s)*m,u*m,-(t*c-e*a)*m,(t*r-e*s)*m]}var _a=class{constructor(t,e,n){this.gl=t,this.vao=e,this.caps=n,this.w=0,this.h=0,this.hdr=n.hdr,this.rt=new ln(t,2,2,{hdr:this.hdr,depth:!0}),this.dof=new ln(t,2,2,{hdr:this.hdr}),this.halfA=new ln(t,2,2,{hdr:this.hdr}),this.halfB=new ln(t,2,2,{hdr:this.hdr}),this.quarterA=new ln(t,2,2,{hdr:this.hdr}),this.quarterB=new ln(t,2,2,{hdr:this.hdr}),this.frostA=new ln(t,2,2,{hdr:this.hdr}),this.frostB=new ln(t,2,2,{hdr:this.hdr}),this.dofBlur=new ln(t,2,2,{hdr:this.hdr}),this.dofOut=new ln(t,2,2,{hdr:this.hdr}),this.pDofPack=$e(t,hi,f0),this.uDofPack=Je(t,this.pDofPack,["tColor","tDepth","uTexel","uFocus","uFar","uStrength","uMaxCoc"]),this.pDofNear=$e(t,hi,p0),this.uDofNear=Je(t,this.pDofNear,["tSrc","uTexel"]),this.pDofBlur=$e(t,hi,m0),this.uDofBlur=Je(t,this.pDofBlur,["tSrc","uDir"]),this.pDofGather=$e(t,hi,g0),this.uDofGather=Je(t,this.pDofGather,["tSrc","tBlur","tNear","uTexel","uH","uMaxCoc","uScale","uHex"]),this.pDof=$e(t,hi,_0),this.uDof=Je(t,this.pDof,["tColor","tDepth","uSceneSize","uTexel","uFocus","uStrength","uMaxCoc","uFrame","uFar"]),this.pDofPref=$e(t,hi,x0),this.uDofPref=Je(t,this.pDofPref,["tSrc","uTexel","uRadius","uBoost"]),this.legacy=typeof location<"u"&&/[?&]dofModel=legacy/.test(location.search),this.dofGain=1,this._first=!0,this.aperture=0,this.focusSm=null,this.maxCocSm=null,this.timing=typeof location<"u"&&/[?&]dofTime=1/.test(location.search),this.debugView=typeof location<"u"&&/[?&]dofDebug=1/.test(location.search),this.dofMs=0,this._px=new Uint8Array(4),this._now=()=>typeof performance<"u"?performance.now():Date.now(),this._lastNow=0,this.pBright=$e(t,hi,y0),this.uBright=Je(t,this.pBright,["tSrc","uTexel","uThreshold","uKnee","uStrength"]),this.pBlur=$e(t,hi,v0),this.uBlur=Je(t,this.pBlur,["tSrc","uDir"]),this.pCopy=$e(t,hi,M0),this.uCopy=Je(t,this.pCopy,["tSrc","uTexel"]),this.frost=new xa(t),this.pComp=$e(t,hi,b0),this.uComp=Je(t,this.pComp,["tScene","tBloom","tWide","tRays","tDof","tCoc","tDepth","tFrostBlur","tFrostMask","uFrostN","uFrostM[0]","uFrostAtlas[0]","uFrostParams[0]","uFrostScale","uFrostDebug","uBloom","uWide","uRays","uExposure","uLift","uContrast","uSaturation","uCurve","uGrain","uVignette","uWarmWhite","uWarmTint","uRes","uTime","uFocus","uDofStrength","uMaxCoc","uFar","uDofOn","uDofGain","uDofLegacy","uDofDebug","uShoulder","uWbOn","uWbGain","uGreen"]),this.frame=0,this.enabled=!0,typeof window<"u"&&(window.__postDebug=this)}resize(t,e){t=Math.max(2,Math.floor(t)),e=Math.max(2,Math.floor(e)),!(t===this.w&&e===this.h)&&(this.w=t,this.h=e,this.rt.resize(t,e),this.dof.resize(Math.max(1,t>>1),Math.max(1,e>>1)),this.halfA.resize(Math.max(1,t>>1),Math.max(1,e>>1)),this.halfB.resize(Math.max(1,t>>1),Math.max(1,e>>1)),this.quarterA.resize(Math.max(1,t>>2),Math.max(1,e>>2)),this.quarterB.resize(Math.max(1,t>>2),Math.max(1,e>>2)),this.frostA.resize(Math.max(1,t>>1),Math.max(1,e>>1)),this.frostB.resize(Math.max(1,t>>1),Math.max(1,e>>1)),this.dofBlur.resize(Math.max(1,t>>1),Math.max(1,e>>1)),this.dofOut.resize(Math.max(1,t>>1),Math.max(1,e>>1)))}beginScene(t=[0,0,0,1]){this.rt.bind();let e=this.gl;e.depthMask(!0),e.clearColor(t[0],t[1],t[2],t[3]),e.clearDepth(1),e.clear(e.COLOR_BUFFER_BIT|e.DEPTH_BUFFER_BIT),e.enable(e.DEPTH_TEST),e.depthFunc(e.LESS)}_pass(t,e,n,s){let r=this.gl;r.useProgram(t),r.bindVertexArray(this.vao);for(let[o,a]of Object.entries(e))a&&a.tex&&r.uniform1i(e[o].loc,a.unit);s?s.bind():(Ws(r),r.viewport(0,0,this.w,this.h)),Ne(r,this.vao)}_sync(){let t=this.gl;Ws(t),t.readPixels(0,0,1,1,t.RGBA,t.UNSIGNED_BYTE,this._px)}render(t,e,n,s,r={}){let o=this.gl,a=this.w,c=this.h,l=this.halfA.w,h=this.halfA.h,d=this.quarterA.w,u=this.quarterA.h;o.disable(o.DEPTH_TEST),o.depthMask(!1);let f=this._now(),m=this._lastNow?Math.min(120,Math.max(0,f-this._lastNow)):16.7;this._lastNow=f;let y=m/1e3,p=!!n.dofOn,g=p?1:0;this._first&&(this.dofGain=g,this._first=!1),this.dofGain+=(g-this.dofGain)*(1-Math.exp(-y*12)),Math.abs(this.dofGain-g)<.02&&(this.dofGain=g);let x=Math.max(.05,r.focus??n.focusStreet??8.5);this.focusSm===null||Math.abs(x-this.focusSm)>1.5||m>120?this.focusSm=x:this.focusSm+=(x-this.focusSm)*(1-Math.exp(-y*18));let M=Math.max(.004,r.maxCoc??n.dofMaxCoc??.03);this.maxCocSm===null||Math.abs(M-this.maxCocSm)>.004?this.maxCocSm=M:this.maxCocSm+=(M-this.maxCocSm)*(1-Math.exp(-y*18));let v=Math.max(0,r.dofStrength??n.dofStrength??.0125),E=Math.max(.1,n.focusEntry??.3),w=Math.max(E+.2,n.focusStreet??8.5),_=Math.max(0,n.dofStrengthFar??v),b=Math.log(Math.max(this.focusSm,E)/E)/Math.log(w/E),P=Math.min(1,Math.max(0,b)),C=v>1e-6?v*Math.pow(Math.max(_,1e-6)/v,P*P*(3-2*P)):0,L=this.maxCocSm;this.aperture=C;let D=Math.max(0,(n.dofScale??1)*this.dofGain),I=D>.002&&C>1e-5,A=0;if(this.timing&&(this._sync(),A=this._now()),I&&!this.legacy){let Q=this.dof.w,it=this.dof.h;this.dof.bind(),o.useProgram(this.pDofPack),o.activeTexture(o.TEXTURE0),o.bindTexture(o.TEXTURE_2D,this.rt.tex),o.uniform1i(this.uDofPack.tColor,0),o.activeTexture(o.TEXTURE1),o.bindTexture(o.TEXTURE_2D,this.rt.depthTex),o.uniform1i(this.uDofPack.tDepth,1),o.uniform2f(this.uDofPack.uTexel,1/a,1/c),o.uniform1f(this.uDofPack.uFocus,this.focusSm),o.uniform1f(this.uDofPack.uFar,Vl),o.uniform1f(this.uDofPack.uStrength,C),o.uniform1f(this.uDofPack.uMaxCoc,L),Ne(o,this.vao),this.quarterA.bind(),o.useProgram(this.pDofNear),o.activeTexture(o.TEXTURE0),o.bindTexture(o.TEXTURE_2D,this.dof.tex),o.uniform1i(this.uDofNear.tSrc,0),o.uniform2f(this.uDofNear.uTexel,1/this.quarterA.w,1/this.quarterA.h),Ne(o,this.vao),o.useProgram(this.pDofBlur),o.activeTexture(o.TEXTURE0),o.bindTexture(o.TEXTURE_2D,this.dof.tex),o.uniform1i(this.uDofBlur.tSrc,0),o.uniform2f(this.uDofBlur.uDir,.9/Q,0),this.dofOut.bind(),Ne(o,this.vao),o.bindTexture(o.TEXTURE_2D,this.dofOut.tex),o.uniform2f(this.uDofBlur.uDir,0,.9/it),this.dofBlur.bind(),Ne(o,this.vao),this.dofOut.bind(),o.useProgram(this.pDofGather),o.activeTexture(o.TEXTURE0),o.bindTexture(o.TEXTURE_2D,this.dof.tex),o.uniform1i(this.uDofGather.tSrc,0),o.activeTexture(o.TEXTURE1),o.bindTexture(o.TEXTURE_2D,this.dofBlur.tex),o.uniform1i(this.uDofGather.tBlur,1),o.activeTexture(o.TEXTURE2),o.bindTexture(o.TEXTURE_2D,this.quarterA.tex),o.uniform1i(this.uDofGather.tNear,2),o.uniform2f(this.uDofGather.uTexel,1/Q,1/it),o.uniform1f(this.uDofGather.uH,c),o.uniform1f(this.uDofGather.uMaxCoc,L),o.uniform1f(this.uDofGather.uScale,D),o.uniform1f(this.uDofGather.uHex,1),Ne(o,this.vao)}else if(I){let Q=Math.max(1,a>>1),it=L*c*.5,gt=Math.min(14,Math.max(1.2,it*.55))*(a/Q)*.5;this.halfB.bind(),o.useProgram(this.pDofPref),o.activeTexture(o.TEXTURE0),o.bindTexture(o.TEXTURE_2D,this.rt.tex),o.uniform1i(this.uDofPref.tSrc,0),o.uniform2f(this.uDofPref.uTexel,1/a,1/c),o.uniform1f(this.uDofPref.uRadius,gt),o.uniform1f(this.uDofPref.uBoost,1.7),Ne(o,this.vao),this.halfA.bind(),o.activeTexture(o.TEXTURE0),o.bindTexture(o.TEXTURE_2D,this.halfB.tex),o.uniform2f(this.uDofPref.uTexel,1/this.halfB.w,1/this.halfB.h),Ne(o,this.vao),this.dof.bind(),o.useProgram(this.pDof),o.activeTexture(o.TEXTURE0),o.bindTexture(o.TEXTURE_2D,this.halfA.tex),o.uniform1i(this.uDof.tColor,0),o.uniform2f(this.uDof.uTexel,1/this.halfA.w,1/this.halfA.h),o.activeTexture(o.TEXTURE1),o.bindTexture(o.TEXTURE_2D,this.rt.depthTex),o.uniform1i(this.uDof.tDepth,1),o.uniform2f(this.uDof.uSceneSize,a,c),o.uniform1f(this.uDof.uFocus,this.focusSm),o.uniform1f(this.uDof.uStrength,v),o.uniform1f(this.uDof.uMaxCoc,L),o.uniform1f(this.uDof.uFrame,this.frame%512),o.uniform1f(this.uDof.uFar,Vl),Ne(o,this.vao),this.dofOut.bind(),o.useProgram(this.pCopy),o.activeTexture(o.TEXTURE0),o.bindTexture(o.TEXTURE_2D,this.dof.tex),o.uniform1i(this.uCopy.tSrc,0),o.uniform2f(this.uCopy.uTexel,1/this.dof.w,1/this.dof.h),Ne(o,this.vao)}if(this.timing){this._sync();let Q=this._now()-A;this.dofMs=this.dofMs?this.dofMs*.8+Q*.2:Q}n.bloomOn&&n.bloomStrength>0&&(this.halfA.bind(),o.useProgram(this.pBright),o.activeTexture(o.TEXTURE0),o.bindTexture(o.TEXTURE_2D,this.rt.tex),o.uniform1i(this.uBright.tSrc,0),o.uniform2f(this.uBright.uTexel,1/a,1/c),o.uniform1f(this.uBright.uThreshold,n.bloomThreshold),o.uniform1f(this.uBright.uKnee,.1),o.uniform1f(this.uBright.uStrength,1),Ne(o,this.vao),this._blur(this.halfA.tex,this.halfB,1/l,0),this._blur(this.halfB.tex,this.halfA,0,1/h),this.quarterA.bind(),o.useProgram(this.pCopy),o.activeTexture(o.TEXTURE0),o.bindTexture(o.TEXTURE_2D,this.halfA.tex),o.uniform1i(this.uCopy.tSrc,0),o.uniform2f(this.uCopy.uTexel,1/l,1/h),Ne(o,this.vao),this._blur(this.quarterA.tex,this.quarterB,1/d,0,1.6),this._blur(this.quarterB.tex,this.quarterA,0,1/u,1.6));let U=this.frost?this.frost.prepare(s):[],O=Math.min(8,U.length);O>0&&(this.frostA.bind(),o.useProgram(this.pCopy),o.activeTexture(o.TEXTURE0),o.bindTexture(o.TEXTURE_2D,this.rt.tex),o.uniform1i(this.uCopy.tSrc,0),o.uniform2f(this.uCopy.uTexel,1/a,1/c),Ne(o,this.vao)),Ws(o),o.viewport(0,0,a,c),o.useProgram(this.pComp),o.activeTexture(o.TEXTURE0),o.bindTexture(o.TEXTURE_2D,this.rt.tex),o.uniform1i(this.uComp.tScene,0),o.activeTexture(o.TEXTURE1),o.bindTexture(o.TEXTURE_2D,this.halfA.tex),o.uniform1i(this.uComp.tBloom,1),o.activeTexture(o.TEXTURE2),o.bindTexture(o.TEXTURE_2D,this.quarterA.tex),o.uniform1i(this.uComp.tWide,2);let B=r.raysTex||null;o.activeTexture(o.TEXTURE3),o.bindTexture(o.TEXTURE_2D,B||this.quarterA.tex),o.uniform1i(this.uComp.tRays,3),o.uniform1f(this.uComp.uRays,B&&r.raysAmount||0),o.activeTexture(o.TEXTURE4),o.bindTexture(o.TEXTURE_2D,this.dofOut.tex),o.uniform1i(this.uComp.tDof,4),o.activeTexture(o.TEXTURE5),o.bindTexture(o.TEXTURE_2D,this.rt.depthTex),o.uniform1i(this.uComp.tDepth,5),o.activeTexture(o.TEXTURE8),o.bindTexture(o.TEXTURE_2D,this.dof.tex),o.uniform1i(this.uComp.tCoc,8),o.uniform1f(this.uComp.uDofOn,p?1:0),o.uniform1f(this.uComp.uDofGain,I?D:0),o.uniform1f(this.uComp.uDofLegacy,this.legacy?1:0),o.uniform1f(this.uComp.uDofDebug,this.debugView?1:0),o.uniform1f(this.uComp.uFocus,this.focusSm??8.5),o.uniform1f(this.uComp.uDofStrength,this.legacy?v:C),o.uniform1f(this.uComp.uMaxCoc,L),o.uniform1f(this.uComp.uFar,Vl);let $=n.bloomOn&&n.bloomStrength>0?n.bloomStrength:0;o.uniform1f(this.uComp.uBloom,$),o.uniform1f(this.uComp.uWide,.35),o.uniform1f(this.uComp.uExposure,e.exposure),o.uniform1f(this.uComp.uWbOn,e.wb===!1?0:1),o.uniform3fv(this.uComp.uWbGain,e.wbGain||[.9,1,1.22]),o.uniform1f(this.uComp.uGreen,e.green===!1?0:1),o.uniform1f(this.uComp.uShoulder,e.shoulder??0),o.uniform1f(this.uComp.uLift,e.lift),o.uniform1f(this.uComp.uContrast,e.contrast),o.uniform1f(this.uComp.uSaturation,e.saturation),o.uniform1f(this.uComp.uCurve,e.curve),o.uniform1f(this.uComp.uGrain,e.grain),o.uniform1f(this.uComp.uVignette,e.vignette),o.uniform3fv(this.uComp.uWarmWhite,e.warmWhite),o.uniform1f(this.uComp.uWbOn,e.wb===!1?0:1),o.uniform3fv(this.uComp.uWbGain,e.wbGain||[.9,1,1.22]),o.uniform1f(this.uComp.uGreen,e.green===!1?0:1),o.uniform3fv(this.uComp.uWarmTint,e.warmTint),o.uniform2f(this.uComp.uRes,a,c),o.uniform1f(this.uComp.uTime,s);let z=a/Math.max(1,window.innerWidth||a);o.activeTexture(o.TEXTURE6),o.bindTexture(o.TEXTURE_2D,this.frostA.tex),o.uniform1i(this.uComp.tFrostBlur,6),o.activeTexture(o.TEXTURE7),o.bindTexture(o.TEXTURE_2D,this.frost.tex),o.uniform1i(this.uComp.tFrostMask,7);let V=new Float32Array(96),Z=new Float32Array(32),ct=new Float32Array(32);for(let Q=0;Q<O;Q++){let it=U[Q],gt=it.slot,[ot,Lt]=it.size,re=S0([[0,0],[ot,0],[ot,Lt],[0,Lt]],it.quad),bt=re&&T0(re);bt&&(V[Q*12]=bt[0],V[Q*12+1]=bt[1],V[Q*12+2]=bt[2],V[Q*12+3]=ot,V[Q*12+4]=bt[3],V[Q*12+5]=bt[4],V[Q*12+6]=bt[5],V[Q*12+7]=Lt,V[Q*12+8]=bt[6],V[Q*12+9]=bt[7],V[Q*12+10]=bt[8],V[Q*12+11]=0),Z[Q*4]=(gt.x+1)/this.frost.atlasSize,Z[Q*4+1]=(gt.y+1)/this.frost.atlasSize,Z[Q*4+2]=(gt.w-2)/this.frost.atlasSize,Z[Q*4+3]=(gt.h-2)/this.frost.atlasSize,ct[Q*4]=it.spec.opacity??1,ct[Q*4+1]=it.spec.milk??.22,ct[Q*4+2]=it.spec.gain??0}o.uniform1i(this.uComp.uFrostN,O),o.uniform1f(this.uComp.uFrostScale,z);let Tt=typeof window<"u"&&Number(window.__frostdbgMode)||0,Y=typeof location<"u"&&/[?&]frostdbg=3/.test(location.search)?3:/[?&]frostdbg=2/.test(location.search)?2:/[?&]frostdbg=1/.test(location.search)?1:0;o.uniform1f(this.uComp.uFrostDebug,Tt||Y),o.uniform4fv(this.uComp["uFrostM[0]"],V),o.uniform4fv(this.uComp["uFrostAtlas[0]"],Z),o.uniform4fv(this.uComp["uFrostParams[0]"],ct),Ne(o,this.vao),this.frame++}_blur(t,e,n,s,r=1){let o=this.gl;e.bind(),o.useProgram(this.pBlur),o.activeTexture(o.TEXTURE0),o.bindTexture(o.TEXTURE_2D,t),o.uniform1i(this.uBlur.tSrc,0),o.uniform2f(this.uBlur.uDir,n*r,s*r),Ne(o,this.vao)}};var ys=(i,t,e)=>{let n=[[0,0],[i,0],[i,t],[0,t]],s=[],r=[];for(let a=0;a<4;a++){let[c,l]=n[a],[h,d]=e[a];s.push([c,l,1,0,0,0,-h*c,-h*l]),r.push(h),s.push([0,0,0,c,l,1,-d*c,-d*l]),r.push(d)}let o=8;for(let a=0;a<o;a++){let c=a;for(let h=a+1;h<o;h++)Math.abs(s[h][a])>Math.abs(s[c][a])&&(c=h);if(Math.abs(s[c][a])<1e-12)return null;c!==a&&([s[c],s[a]]=[s[a],s[c]],[r[c],r[a]]=[r[a],r[c]]);let l=s[a][a];for(let h=a;h<o;h++)s[a][h]/=l;r[a]/=l;for(let h=0;h<o;h++){if(h===a)continue;let d=s[h][a];if(d){for(let u=a;u<o;u++)s[h][u]-=d*s[a][u];r[h]-=d*r[a]}}}return r},Zd=(i,t)=>[i[0]*t[0]+i[4]*t[1]+i[8]*t[2]+i[12],i[1]*t[0]+i[5]*t[1]+i[9]*t[2]+i[13],i[2]*t[0]+i[6]*t[1]+i[10]*t[2]+i[14]],w0={w:412,h:892};var ei={kb:260,ease:"cubic-bezier(.22,.61,.36,1)",capClosed:150,capOpen:297},un=(i,t=24)=>`<svg viewBox="0 0 ${t} ${t}" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${i}</svg>`,Oe={back:un('<path d="M14.8 5 7.6 12l7.2 7"/>'),help:un('<circle cx="12" cy="12" r="8.6"/><path d="M9.6 9.4a2.5 2.5 0 1 1 3.4 2.3c-.7.3-1 .9-1 1.7"/><circle cx="12" cy="17" r=".85" fill="currentColor" stroke="none"/>'),headset:un('<path d="M4.8 14.4v-2.2a7.2 7.2 0 0 1 14.4 0v2.2"/><rect x="2.9" y="12.4" width="3.6" height="5.6" rx="1.7"/><rect x="17.5" y="12.4" width="3.6" height="5.6" rx="1.7"/>'),menu:un('<path d="M4 7.4h16M4 12h16M4 16.6h16"/>'),mic:un('<rect x="9.2" y="3.4" width="5.6" height="10.2" rx="2.8"/><path d="M6.4 11.4a5.6 5.6 0 0 0 11.2 0M12 17v3.4"/>'),image:un('<rect x="3.6" y="5" width="16.8" height="14" rx="3"/><circle cx="8.6" cy="10" r="1.5"/><path d="m4.6 16.4 4.6-4.2 3.4 3.1 2.7-2.4 4.1 3.6"/>'),camera:un('<path d="M4.2 8.4h3.1l1.3-2h6.8l1.3 2h3.1v9.4a1.8 1.8 0 0 1-1.8 1.8H6a1.8 1.8 0 0 1-1.8-1.8z"/><circle cx="12" cy="13" r="3.2"/>'),wave:un('<path d="M4 12h1.6M7 8.6v6.8M10 5.8v12.4M13 8v8M16 9.6v4.8M19 11.2v1.6"/>'),smile:un('<circle cx="12" cy="12" r="8.4"/><path d="M8.9 14.2c.8 1.1 1.9 1.7 3.1 1.7s2.3-.6 3.1-1.7M9.4 9.6h.01M14.6 9.6h.01"/>'),plus:un('<path d="M12 4.6v14.8M4.6 12h14.8"/>'),grid:un('<rect x="4.2" y="4.2" width="6.2" height="6.2" rx="2"/><rect x="13.6" y="4.2" width="6.2" height="6.2" rx="2"/><rect x="4.2" y="13.6" width="6.2" height="6.2" rx="2"/><rect x="13.6" y="13.6" width="6.2" height="6.2" rx="2"/>'),down:un('<path d="m6.6 9.8 5.4 5.2 5.4-5.2"/>'),shift:un('<path d="M12 4.4 4.4 12.2h3.9v6.2h7.4v-6.2h3.9z"/>'),del:un('<path d="M9.4 4.8h7.2a3.2 3.2 0 0 1 3.2 3.2v8a3.2 3.2 0 0 1-3.2 3.2H9.4L3.6 12z"/><path d="m9.8 9.6 4.8 4.8M14.6 9.6l-4.8 4.8"/>'),enter:un('<path d="M19 5v7a3 3 0 0 1-3 3H6.4"/><path d="m10.4 11.4-4.2 3.6 4.2 3.6"/>')},$d='<span class="wavebar"><u></u><u></u><u></u><u></u><u></u><u></u><u></u><u></u><u></u></span>',Wl={app:'<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M4.2 9.1h7.6v3.4a1.1 1.1 0 0 1-1.1 1.1H5.3a1.1 1.1 0 0 1-1.1-1.1z" fill="currentColor"/><path d="M5.5 8.2a2.5 2.5 0 0 1 5 0z" fill="currentColor"/><circle cx="6.5" cy="7.3" r=".55" fill="#2f5c86"/><circle cx="9.5" cy="7.3" r=".55" fill="#2f5c86"/><path d="M4.6 6.6 3.4 5.5M11.4 6.6l1.2-1.1" stroke="currentColor" stroke-width=".9" stroke-linecap="round"/></svg>',sig:'<svg viewBox="0 0 15 12" aria-hidden="true"><rect x="0" y="7.6" width="2.9" height="4.4" rx=".9"/><rect x="4" y="5.4" width="2.9" height="6.6" rx=".9"/><rect x="8" y="2.9" width="2.9" height="9.1" rx=".9"/><rect x="12" y="0" width="2.9" height="12" rx=".9"/></svg>',sigOff:'<svg viewBox="0 0 15 12" aria-hidden="true" opacity=".6"><rect x="0" y="7.6" width="2.9" height="4.4" rx=".9"/><rect x="4" y="5.4" width="2.9" height="6.6" rx=".9"/><rect x="8" y="2.9" width="2.9" height="9.1" rx=".9"/><rect x="12" y="0" width="2.9" height="12" rx=".9"/><path d="m9.7 7.2 4.4 4.4m0-4.4-4.4 4.4" fill="none" stroke="#101013" stroke-width="2.2" stroke-linecap="round"/><path d="m9.7 7.2 4.4 4.4m0-4.4-4.4 4.4" fill="none" stroke="currentColor" stroke-width=".9" stroke-linecap="round"/></svg>'},E0=i=>[...i].map((t,e)=>`<i style="--i:${e}">${t}</i>`).join(""),Xl=i=>i.map(([t,e])=>({k:t,t:t.toUpperCase(),hint:e})),A0={abc:[Xl([["q","1"],["w","2"],["e","3"],["r","4"],["t","5"],["y","6"],["u","7"],["i","8"],["o","9"],["p","0"]]),Xl([["a","-"],["s","/"],["d",":"],["f",";"],["g","("],["h",")"],["j","~"],["k",'"'],["l","'"]]),[{mod:"shift",cls:"shift",ico:Oe.shift}].concat(Xl([["z","@"],["x","#"],["c","$"],["v","%"],["b","&"],["n","*"],["m","?"]])).concat([{k:"backspace",cls:"del",ico:Oe.del}]),[{mod:"num",t:"\u7B26\u53F7"},{mod:"num",t:"123"},{k:",",t:"\uFF0C"},{k:"space",cls:"space",html:$d},{mod:"lang",html:'<span class="kb-lang"><b>\u4E2D</b><u>\u82F1</u></span>'},{mod:"enter",html:Oe.enter}]],num:["1234567890".split("").map(i=>({k:i,t:i})),"@#$%&*()-+".split("").map(i=>({k:i,t:i})),[{mod:"shift",cls:"shift",ico:Oe.shift}].concat("\uFF0C\u3002\uFF1F\uFF01\uFF1A\uFF1B\u201C".split("").map(i=>({k:i,t:i}))).concat([{k:"backspace",cls:"del",ico:Oe.del}]),[{mod:"num",t:"ABC"},{mod:"num",t:"123",cls:"on"},{k:",",t:"\uFF0C"},{k:"space",cls:"space",html:$d},{mod:"lang",html:'<span class="kb-lang"><b>\u4E2D</b><u>\u82F1</u></span>'},{mod:"enter",html:Oe.enter}]]};function R0(i){let t=["key"];i.k&&i.k.length>1&&t.push("w-"+i.k),i.mod&&t.push("mod"),i.cls&&t.push(i.cls);let e=i.k?` data-k="${i.k}"`:i.mod?` data-mod="${i.mod}"`:"",n=(i.ico?"":i.hint?`<em>${i.hint}</em>`:"")+(i.ico||i.html||(i.t?`<span class="t">${i.t}</span>`:""));return`<i class="${t.join(" ")}"${e}>${n}</i>`}function Jd(i){return A0[i].map(t=>`<div class="kb-row">${t.map(R0).join("")}</div>`).join("")}var C0={0:"08:33",2:"08:49"},ya=class{constructor(t,{w:e=.07273,h:n=.15749,cssW:s=w0.w,body:r=!0}={}){this.w=e,this.h=n,this.cssW=s,this.cssH=Math.round(s*(n/e)),this.el=document.createElement("div"),this.el.id="screen",this.el.innerHTML=`
      <img id="screenPhoto" class="photo-main" src="./media/photo-placeholder.jpg" alt="">
      <img id="screenPhotoGlow" class="photo-glow" src="./media/photo-placeholder.jpg" alt="" aria-hidden="true">
      <div class="photo-vignette"></div>
      <div class="photo-grain"></div>
      <div class="screen-bar">
        <span class="sb-left">
          <span id="screenTime" class="sb-time">9:44</span>
          <i class="sb-app" aria-hidden="true">${Wl.app}</i>
          <span class="sb-more" aria-hidden="true"><u></u><u></u><u></u></span>
        </span>
        <span class="sb-right">
          <span class="sb-rate" aria-label="28.2 KB/s"><b>28.2</b><u>KB/s</u></span>
          <b class="sb-5g">5G</b>
          <i class="sb-sig" aria-hidden="true">${Wl.sig}</i>
          <i class="sb-sig sb-sig-off" aria-hidden="true">${Wl.sigOff}</i>
          <i class="sb-batt" style="--lvl:.57" aria-label="\u7535\u91CF 57%"><u></u><b>57</b></i>
        </span>
      </div>
      <button class="notice" hidden><small>\u6D88\u606F\u3000\xB7\u3000\u521A\u521A</small><strong>\u6797\u5C0F\u96E8</strong>\u665A\u4E0A\u5403\u591C\u5BB5\u6765\u4E0D\u6765\uFF1F</button>
      <div class="screen-head" id="screenHead">
        <i class="sh-back">${Oe.back}</i>
        <b class="sh-badge">3</b>
        <span class="sh-title">\u6797\u5C0F\u96E8</span>
        <i class="sh-help">${Oe.help}</i>
        <span class="sh-tools"><i class="sh-ico">${Oe.headset}</i><i class="sh-ico">${Oe.menu}</i></span>
      </div>
      <div class="screen-caption" id="screenCaption"></div>
      <div class="screen-glare"></div>
      <div class="screen-chat" id="screenChat">
        <div class="chat-sys">\u5BF9\u65B9\u64A4\u56DE\u4E86\u4E00\u6761\u6D88\u606F<b></b></div>
      </div>
      <div class="screen-composer">
        <div class="composer-row">
          <div class="composer-input">
            <div class="composer-text kb-text" id="kbText"></div>
            <div class="composer-ph" id="composerPh" aria-hidden="true">${E0("\u76F4\u63A5\u6253\u5B57\u56DE\u590D\u2026")}</div>
          </div>
          <div class="composer-send" data-k="send">\u53D1\u9001</div>
        </div>
        <div class="composer-ico">
          <i class="ico">${Oe.mic}</i><i class="ico">${Oe.image}</i><i class="ico">${Oe.camera}</i>
          <i class="ico">${Oe.wave}</i><i class="ico">${Oe.smile}</i><i class="ico">${Oe.plus}</i>
        </div>
      </div>
      <div class="screen-ime" id="screenKb">
        <div class="ime-bar">
          <i class="ime-grid">${Oe.grid}</i>
          <span class="ime-say"><i class="ime-mic">${Oe.mic}</i>\u70B9\u51FB\u8BF4\u8BDD</span>
          <i class="ime-down">${Oe.down}</i>
        </div>
        <div class="kb-rows">${Jd("abc")}</div>
      </div>
      <div class="screen-home"></div>
    `,this.el.style.width=this.cssW+"px",this.el.style.height=this.cssH+"px",this.cornerRadius=null,this.hasBody=!!r,this.bodyW=this.cssW*1.077,this.bodyH=this.cssH*1.022,this.bodyEl=null,this.bodyOpacity=1,this.hasBody&&(this.bodyEl=document.createElement("div"),this.bodyEl.className="phone-body",this.bodyEl.style.width=this.bodyW+"px",this.bodyEl.style.height=this.bodyH+"px",t.appendChild(this.bodyEl)),t.appendChild(this.el),this.img=this.el.querySelector("#screenPhoto"),this.imgGlow=this.el.querySelector("#screenPhotoGlow"),this.caption=this.el.querySelector("#screenCaption"),this.glare=this.el.querySelector(".screen-glare"),this.kb=this.el.querySelector("#screenKb"),this.kbRows=this.el.querySelector(".kb-rows"),this.kbText=this.el.querySelector("#kbText"),this.sendBtn=this.el.querySelector(".composer-send"),this.composerInput=this.el.querySelector(".composer-input"),this.composerPh=this.el.querySelector("#composerPh"),this.el.style.setProperty("--kb-dur",ei.kb+"ms"),this.el.style.setProperty("--kb-ease",ei.ease),this.el.style.setProperty("--cap-w-closed",ei.capClosed+"px"),this.el.style.setProperty("--cap-w-open",ei.capOpen+"px"),this.el.__screen=this,this.chatEl=this.el.querySelector("#screenChat"),this._kbText="",this.layer="abc",this.shift=!1;let o=a=>{let c=a.target.closest("[data-mod]"),l=a.target.closest("[data-k]");if(!c&&!l)return;if(a.preventDefault(),c){this._onMod(c.dataset.mod);return}let h=l.dataset.k;if(this.flashKey(h),this.shift&&h.length===1&&h>="a"&&h<="z"){this.onKey&&this.onKey(h.toUpperCase()),this._setShift(!1);return}this.onKey&&this.onKey(h)};this.kb.onpointerdown=o,this.el.querySelector(".composer-send").onpointerdown=o,this.brightness=1,this.opacity=1,this.visible=!1,this.grade=!0,this.chatPhotoUrl="./media/photo-placeholder.jpg",this._msgCount=0}_setShift(t){this.shift=!!t,this.kb.classList.toggle("shift-on",this.shift)}_onMod(t){if(t==="shift"){this._setShift(!this.shift),this.flashEl(this.kb.querySelector('[data-mod="shift"]'));return}if(t==="num"){this.layer=this.layer==="abc"?"num":"abc",this.kbRows.innerHTML=Jd(this.layer),this.kb.classList.toggle("layer-num",this.layer==="num");return}if(t==="lang"){this.kb.classList.toggle("lang-cn"),this.flashEl(this.kb.querySelector('[data-mod="lang"]'));return}this.flashEl(this.kb.querySelector('[data-mod="'+t+'"]'))}showKeyboard(t){let e=!!t,n=this.el.classList.contains("kb-on");if(e===n){e||this.setKeyboardText("");return}this.el.classList.toggle("kb-on",e),e||this.setKeyboardText("")}get kbAnim(){return{duration:ei.kb,easing:ei.ease,capClosed:ei.capClosed,capOpen:ei.capOpen}}setKeyboardText(t){let e=String(t||""),n=this._kbText;if(this._kbText=e,this.kbText&&(this.kbText.textContent=e,this.kbText.classList.toggle("has",e.length>0),this.kbText.dataset.len=String(e.length)),this.sendBtn&&this.sendBtn.classList.toggle("ready",e.trim().length>0),!(n===e||!this.el.classList.contains("kb-on")))if(e.length===n.length+1&&e.startsWith(n)){let s=e.slice(-1);this.flashKey(s===" "?"space":s)}else n.length===e.length+1&&n.startsWith(e)&&this.flashKey("backspace")}flashEl(t){t&&(t.classList.add("down"),clearTimeout(t._t),t._t=setTimeout(()=>t.classList.remove("down"),110))}flashKey(t){if(!t)return;let e=String(t).toLowerCase(),n=this.el.querySelectorAll("[data-k]");for(let s of n)if(s.dataset.k===e){this.flashEl(s);return}}_makeRow({mine:t=!1,typing:e=!1,photo:n=!1}={}){let s=document.createElement("div");s.className="chat-bubble"+(t?" mine":"")+(e?" typing":"")+(n?" photo":"");let r=C0[this._msgCount];return s.innerHTML=(r?`<div class="cb-time">${r}</div>`:"")+'<div class="cb-row"><div class="cb-ava"></div><div class="cb-body"><span class="cb-text"></span></div></div>',this._msgCount++,s}chatAdd({text:t="",mine:e=!1,typing:n=!1}={}){let s=this._makeRow({mine:e,typing:n}),r=s.querySelector(".cb-text");return n?r.innerHTML="<i></i><i></i><i></i>":r.textContent=t,this.chatEl.appendChild(s),this.chatEl.scrollTop=this.chatEl.scrollHeight,s}chatAddPhoto(t,{mine:e=!0}={}){let n=this._makeRow({mine:e,photo:!0}),s=document.createElement("img");return s.alt="\u7167\u7247",s.src=t||this.chatPhotoUrl||"./media/photo-placeholder.jpg",n.querySelector(".cb-body").appendChild(s),this.chatEl.appendChild(n),this.el.classList.add("chat-on"),this.chatEl.scrollTop=this.chatEl.scrollHeight,n}chatShow(t,e=!0){t&&(t.classList.toggle("on",!!e),e&&(this.chatEl.scrollTop=this.chatEl.scrollHeight))}chatSetText(t,e){if(!t)return;t.classList.remove("typing");let n=t.querySelector(".cb-text");n?n.textContent=e:t.textContent=e,t.classList.add("on"),this.chatEl.scrollTop=this.chatEl.scrollHeight}chatHideAll(){for(let t of this.chatEl.querySelectorAll(".chat-bubble"))t.classList.remove("on")}setGrade(t){this.grade=!!t,this.el.classList.toggle("graded",this.grade)}setPhoto(t){if(!t)return Promise.resolve(!1);let e=this._photoToken=(this._photoToken||0)+1;return new Promise(n=>{let s=new Image;s.decoding="async",s.onload=()=>{if(e!==this._photoToken)return n(!1);this.img.src=t,this.imgGlow&&(this.imgGlow.src=t),this.chatPhotoUrl=t;for(let r of this.el.querySelectorAll(".chat-bubble.photo img"))r.src=t;this.el.classList.add("has-photo"),n(!0)},s.onerror=()=>{console.warn("[screen] photo \u89E3\u7801\u5931\u8D25\uFF0C\u4FDD\u7559\u5360\u4F4D\u56FE"),n(!1)},s.src=t})}setCaption(t){this.caption.textContent=t||""}setDisplayRadius(t){return!Number.isFinite(t)||t<=0||t>this.cssW*.5?!1:(this.cornerRadius=t,this.el.style.borderRadius=t.toFixed(2)+"px",!0)}update(t,e,n,s){let r=this.w/2,o=this.h/2,c=[[-r,o,6e-4],[r,o,6e-4],[r,-o,6e-4],[-r,-o,6e-4]].map(h=>Zd(s,h)),l=null;return this.bodyEl&&(l=[[-.037,.076,2e-4],[.037,.076,2e-4],[.037,-.076,2e-4],[-.037,-.076,2e-4]].map(f=>Zd(s,f))),this.updateFromWorldCorners(t,e,n,c,l)}updateFromWorldCorners(t,e,n,s,r=null){let o=[];for(let h of s){let d=t.project(h,e,n);if(d.behind)return this.hide(),!1;o.push([d.x,d.y])}let a=null;if(this.bodyEl&&r){let h=[];for(let d of r){let u=t.project(d,e,n);if(u.behind)return this.hide(),!1;h.push([u.x,u.y])}a=ys(this.bodyW,this.bodyH,h)}let c=ys(this.cssW,this.cssH,o);if(!c||this.bodyEl&&!a)return this.hide(),!1;a&&(this.bodyEl.style.display="",this.bodyEl.style.transform=`matrix3d(${a[0]},${a[3]},0,${a[6]},${a[1]},${a[4]},0,${a[7]},0,0,1,0,${a[2]},${a[5]},0,1)`,this.bodyEl.style.opacity=String(Math.max(0,Math.min(1,this.bodyOpacity)))),this.el.style.display="",this.el.style.transform=`matrix3d(${c[0]},${c[3]},0,${c[6]},${c[1]},${c[4]},0,${c[7]},0,0,1,0,${c[2]},${c[5]},0,1)`,this.el.style.filter=`brightness(${this.brightness.toFixed(3)})`,this.el.style.opacity=String(this.opacity),this.visible=!0;let l=Math.max(0,1-Math.abs(t.yaw)*0);return this.glare.style.opacity=String(.75+.25*l),!0}hide(){this.el.style.display!=="none"&&(this.el.style.display="none"),this.bodyEl&&(this.bodyEl.style.display="none"),this.visible=!1}setBodyOpacity(t){this.bodyOpacity=Math.max(0,Math.min(1,t)),this.bodyEl&&(this.bodyEl.style.opacity=String(this.bodyOpacity))}};var xt={w:.0736,h:.152,t:.008,r:.0105},Ee={w:.0687,h:.1488,cy:0};function Qr(i,t,e,n,s){let r=Math.abs(i)-e/2+s,o=Math.abs(t)-n/2+s;return Math.hypot(Math.max(r,0),Math.max(o,0))+Math.min(Math.max(r,o),0)-s}var Zi=(i,t,e,n,s)=>Qr(i,t,e,n,s)<0,P0=(i,t,e,n,s,r)=>{let o=Qr(i,t,e,n,s);return o<0&&o>-r};function Zl(i){let t=i|0;return()=>{t|=0,t=t+1831565813|0;let e=Math.imul(t^t>>>15,1|t);return e=e+Math.imul(e^e>>>7,61|e)^e,((e^e>>>14)>>>0)/4294967296}}function I0(){let i=Zl(20261112),t=[],e=(E,w,_,b,P,C,L)=>{t.push([E,w,_,b,P,C,L])},n=[.045,.044,.048],s=[.6,.578,.548],r=[.415,.398,.376],o=[.735,.712,.678],a=16e3;for(let E=0;E<a*4;E++){let w=(i()-.5)*xt.w,_=(i()-.5)*xt.h;if(!Zi(w,_,xt.w,xt.h,xt.r))continue;let b=w,P=_-Ee.cy;if(Zi(b,P,Ee.w,Ee.h,.006))continue;let D=Qr(w,_,xt.w,xt.h,xt.r)>-.0017,I=.85+i()*.3;if(D)e(w,_,xt.t/2+4e-5,o[0]*I,o[1]*I,o[2]*I,1);else{let A=[.085,.084,.09];e(w,_,xt.t/2,A[0]*I,A[1]*I,A[2]*I,1)}}let c=9e3;for(let E=0;E<c*2;E++){let w=(i()-.5)*xt.w,_=(i()-.5)*xt.h;if(!Zi(w,_,xt.w,xt.h,xt.r))continue;let b=.82+i()*.36;e(w,_,-xt.t/2,s[0]*b,s[1]*b,s[2]*b,1)}let l=7e3;for(let E=0;E<l;E++){let w=(i()-.5)*(xt.w+.002),_=(i()-.5)*(xt.h+.002);if(!P0(w,_,xt.w,xt.h,xt.r,.0016))continue;let b=(i()-.5)*xt.t,P=.9+i()*.25;e(w,_,b,o[0]*P,o[1]*P,o[2]*P,1)}let h=.0285,d=.0285,u=-.0165,f=.052;for(let E=0;E<2600;E++){let w=u+(i()-.5)*h,_=f+(i()-.5)*d;if(!Zi(w-u,_-f,h,d,.008))continue;let b=-xt.t/2-.0011+(i()-.5)*4e-4,P=.85+i()*.3;e(w,_,b,.115*P,.112*P,.118*P,1)}for(let[E,w]of[[-.0042,0],[.0042,0]])for(let _=0;_<900;_++){let b=i()*Math.PI*2,P=.0055+(i()-.5)*.0012,C=u+E+Math.cos(b)*P,L=f+w+Math.sin(b)*P,D=-xt.t/2-.0019,I=.45+i()*.35;e(C,L,D,.075*I,.078*I,.09*I,1)}for(let E=0;E<420;E++){let w=(i()-.5)*.01,_=xt.h/2-.0105;e(w,_+(i()-.5)*.0012,xt.t/2+5e-5,.03,.03,.034,1)}let m=t.length,y=new ArrayBuffer(m*16),p=new Float32Array(y),g=new Uint8Array(y),x=new Float32Array(m),M=ma(62e-5),v=0;for(let E=0;E<m;E++){let w=t[E];p[v*4+0]=w[0],p[v*4+1]=w[1],p[v*4+2]=w[2],g[v*16+12]=Math.round(w[3]*255),g[v*16+13]=Math.round(w[4]*255),g[v*16+14]=Math.round(w[5]*255),g[v*16+15]=M,x[v]=i(),v++}return{buffer:y,count:m,rand:x}}function vs(i,t,e,n){let s=i/2,r=t/2,o=s-e,a=r-e,c=[],l=(d,u,f,m)=>{let y=Math.hypot(f-d,m-u),p=Math.max(1,Math.round(y/n));for(let g=0;g<p;g++){let x=g/p;c.push([d+(f-d)*x,u+(m-u)*x])}},h=(d,u,f)=>{let m=Math.PI/2*e,y=Math.max(2,Math.round(m/n));for(let p=0;p<y;p++)c.push([d+Math.cos(f+p/y*Math.PI/2)*e,u+Math.sin(f+p/y*Math.PI/2)*e])};return l(-o,r,o,r),h(o,a,0),l(s,a,s,-a),h(o,-a,-Math.PI/2),l(o,-r,-o,-r),h(-o,-a,Math.PI),l(-s,-a,-s,a),h(-o,a,Math.PI/2),c}function L0(i=.85,t=1){let e=Zl(88112233),n=[],s=(I,A,U,O,B,$,z)=>n.push([I,A,U,O,B,$,z]),r=(I,A=1)=>[I[0]*i*A,I[1]*i*A,I[2]*i*A],o=r([.86,.83,.78]),a=r([1.02,.99,.93]),c=r([.09,.09,.1]),l=r([.9,.88,.84]),h=r([.13,.13,.14]),d=r([.05,.05,.06]),u=.00105,f=.0016/Math.max(.4,t),m=vs(xt.w,xt.h,xt.r,f);for(let[I,A]of m)s(I,A,xt.t/2+2e-5,o[0]*.22,o[1]*.22,o[2]*.22,u*.62);let y=vs(xt.w-.0012,xt.h-.0012,Math.max(.003,xt.r-.0012),f);for(let[I,A]of y)s(I,A,xt.t/2-4e-4,...r([.52,.5,.47]),u*.7);let p=vs(Ee.w,Ee.h,.0075,f*.8);for(let[I,A]of p)s(I,A+Ee.cy,xt.t/2+2e-5,...c,u*.7);let g=vs(Ee.w+9e-4,Ee.h+9e-4,.008,f*.8);for(let[I,A]of g)s(I,A+Ee.cy,xt.t/2+4e-5,...r([.34,.33,.31]),u*.5);let x=[{inset:7e-4,col:[.36,.35,.34],k:.8},{inset:.0016,col:[.24,.23,.24],k:.75}];for(let I of x){let A=xt.w-I.inset*2,U=xt.h-I.inset*2,O=Math.max(.003,xt.r-I.inset),B=vs(A,U,O,.0014/Math.max(.4,t));for(let[$,z]of B){let V=.85+e()*.3;s($,z,xt.t/2,...r([I.col[0]*V,I.col[1]*V,I.col[2]*V]),u*I.k)}}let M=Math.round(110*t);for(let I=0;I<M*3;I++){let A=(e()-.5)*xt.w,U=(e()-.5)*xt.h;if(!Zi(A,U,xt.w,xt.h,xt.r)||Zi(A,U-Ee.cy,Ee.w,Ee.h,.0075))continue;let O=.7+e()*.6;s(A,U,xt.t/2,...r([.3*O,.29*O,.28*O]),u*.7)}let v=xt.w/2,E=(I,A,U)=>{let O=Math.max(3,Math.round(U/.0016));for(let B=0;B<O;B++){let $=A-U/2+(B+.5)/O*U;s(I*(v+25e-5),$,xt.t/2-6e-4,...a,u*.85),s(I*(v+25e-5),$,-xt.t/2+6e-4,...o,u*.8)}};E(1,.02,.011),E(1,.004,.011),E(1,-.03,.009),E(-1,.026,.006);for(let I=0;I<26;I++){let A=-.005+I/25*.01;s(A,xt.h/2-.0085,xt.t/2+5e-5,...c,u*.7)}let w=n.length,_=new ArrayBuffer(w*16),b=new Float32Array(_),P=new Uint8Array(_),C=new Float32Array(w),L=ma(u),D=0;for(let I=0;I<w;I++){let A=n[I];b[D*4+0]=A[0],b[D*4+1]=A[1],b[D*4+2]=A[2],P[D*16+12]=Math.max(0,Math.min(255,Math.round(A[3]*255))),P[D*16+13]=Math.max(0,Math.min(255,Math.round(A[4]*255))),P[D*16+14]=Math.max(0,Math.min(255,Math.round(A[5]*255))),P[D*16+15]=L,C[D]=e(),D++}return{buffer:_,count:w,rand:C}}var jr=[0,-.305,.952],ql=(()=>{let i=[-.55,.72,.42],t=Math.hypot(i[0],i[1],i[2]);return[i[0]/t,i[1]/t,i[2]/t]})();function D0(i,t,e,n,s){let r=e/2-s,o=n/2-s,a=Math.abs(i)-r,c=Math.abs(t)-o;if(a>0&&c>0){let l=Math.hypot(a,c)||1;return[Math.sign(i)*a/l,Math.sign(t)*c/l,0]}return a>0?[Math.sign(i),0,0]:c>0?[0,Math.sign(t),0]:[0,0,0]}var Yl=1.45,Kl=1;function N0(i,t,e=1){let n=Math.max(0,i[0]*ql[0]+i[1]*ql[1]+i[2]*ql[2]),s=Math.max(0,i[1]),r=(.58+.5*n+.18*s)*e;return[Math.min(1,t[0]*r),Math.min(1,t[1]*r),Math.min(1,t[2]*r)]}function F0(i){let t=Math.abs(i[0]*jr[0]+i[1]*jr[1]+i[2]*jr[2]);return Math.pow(1-Math.min(1,t),2.4)}function U0(i=1,t=1){let e=Zl(20261113),n=[],s=(C,L,D,I,A,U,O)=>n.push([C,L,D,I*i,A*i,U*i,O]),r=[.62,.6,.56],o=[.28,.27,.25],a=[.055,.055,.062],c=8e-4,l=8e-4/Math.max(.4,t),h=(C,L,D,I,A,U=1,O=.05)=>{let B=F0(I),$=N0(I,A,U*(1+(Kl-1)*B)),z=1+(e()-.5)*2*O,V=c*(1+(Yl-1)*B);s(C,L,D,$[0]*z,$[1]*z,$[2]*z,V)},d=xt.w/2,u=xt.h/2,f=()=>(e()-.5)*l*.6,m=()=>(e()-.5)*l*.6;for(let C=-u+l/2;C<u;C+=l)for(let L=-d+l/2;L<d;L+=l){let D=L+f(),I=C+m();if(!Zi(D,I,xt.w,xt.h,xt.r)||Zi(D,I-Ee.cy,Ee.w,Ee.h,.0075))continue;let U=Qr(D,I,xt.w,xt.h,xt.r)>-8e-4;h(D,I,xt.t/2+2e-5,[0,0,1],U?r:a,U?.55:.95,.04)}let y=vs(xt.w,xt.h,xt.r,l),p=5;for(let[C,L]of y){let D=D0(C,L,xt.w,xt.h,xt.r);if(!(!D[0]&&!D[1]))for(let I=0;I<p;I++){let A=-xt.t/2+I/(p-1)*xt.t+(e()-.5)*xt.t*.03;h(C,L,A,D,o,1,.06)}}let g=vs(Ee.w+4e-4,Ee.h+4e-4,.0077,l*.9);for(let[C,L]of g)h(C,L+Ee.cy,xt.t/2+3e-5,[0,0,1],a,.8,.03);let x=xt.w/2,M=(C,L,D)=>{for(let I=L-D/2;I<=L+D/2;I+=l*.9)for(let A=0;A<5;A++){let U=-xt.t/2+A/4*xt.t;h(C*(x+35e-5),I,U,[C,0,0],r,1.05,.03)}};M(1,.019,.01),M(1,.003,.01),M(1,-.03,.008),M(-1,.026,.005);for(let C=-.005;C<=.005;C+=7e-4)h(C,xt.h/2-.0085,xt.t/2+5e-5,[0,0,1],[.03,.03,.035],1,.02);let v=n.length,E=new ArrayBuffer(v*16),w=new Float32Array(E),_=new Uint8Array(E),b=new Float32Array(v),P=0;for(let C=0;C<v;C++){let L=n[C];w[P*4+0]=L[0],w[P*4+1]=L[1],w[P*4+2]=L[2],_[P*16+12]=Math.max(0,Math.min(255,Math.round(L[3]*255))),_[P*16+13]=Math.max(0,Math.min(255,Math.round(L[4]*255))),_[P*16+14]=Math.max(0,Math.min(255,Math.round(L[5]*255))),_[P*16+15]=ma(L[6]),b[P]=e(),P++}return{buffer:E,count:v,rand:b}}var va=class{constructor(t,e,n={}){let s=n.style||"shaded";this.camera=e,this.dist=n.dist??.265,this.low=n.low??-.02,this.tilt=n.tilt??.32,Yl=n.rimSize??1.45,Kl=n.rimGain??1.06;{let{fwd:o,up:a}=e.basis(),c=[-o[0]+a[0]*this.tilt,-o[1]+a[1]*this.tilt,-o[2]+a[2]*this.tilt],l=Math.hypot(c[0],c[1],c[2])||1;c=c.map(m=>m/l);let h=[a[1]*c[2]-a[2]*c[1],a[2]*c[0]-a[0]*c[2],a[0]*c[1]-a[1]*c[0]],d=Math.hypot(h[0],h[1],h[2])||1;h=h.map(m=>m/d);let u=[c[1]*h[2]-c[2]*h[1],c[2]*h[0]-c[0]*h[2],c[0]*h[1]-c[1]*h[0]],f=[-o[0],-o[1],-o[2]];jr=[f[0]*h[0]+f[1]*h[1]+f[2]*h[2],f[0]*u[0]+f[1]*u[1]+f[2]*u[2],f[0]*c[0]+f[1]*c[1]+f[2]*c[2]]}let r=s==="noise"?I0():s==="structured"?L0(n.dim??.85,n.density??1):U0(n.dim??1,n.density??1);this.style=s,this.spacing=8e-4,this.dotRatio=s==="shaded"?1.35:0,this.raw=r.buffer,this.rawCount=r.count,this.cloud=new Ys(t,{buffer:r.buffer,count:r.count,rand:r.rand,isPhone:!0}),this.camera=e,this.drop=0,this.dissolve=0,this.shake=0,this.offset=[0,0,0],this.model=new Float32Array(16),this.dist=n.dist??.265,this.low=n.low??-.02,this.tilt=n.tilt??.32,this._updateModel()}center(){let{fwd:t,up:e}=this.camera.basis(),n=this.camera.pos;return[n[0]+t[0]*this.dist+e[0]*this.low,n[1]+t[1]*this.dist+e[1]*this.low,n[2]+t[2]*this.dist+e[2]*this.low]}axes(){let{fwd:t,up:e}=this.camera.basis(),n=[-t[0]+e[0]*this.tilt,-t[1]+e[1]*this.tilt,-t[2]+e[2]*this.tilt],s=Math.hypot(...n)||1;n=n.map(c=>c/s);let r=[e[1]*n[2]-e[2]*n[1],e[2]*n[0]-e[0]*n[2],e[0]*n[1]-e[1]*n[0]],o=Math.hypot(...r)||1;r=r.map(c=>c/o);let a=[n[1]*r[2]-n[2]*r[1],n[2]*r[0]-n[0]*r[2],n[0]*r[1]-n[1]*r[0]];return{x:r,y:a,n}}_updateModel(){let{x:t,y:e,n}=this.axes(),s=this.center(),{up:r}=this.camera.basis(),o=this.drop*.2,a=this.camera.basis().fwd,c=this.drop*.055,l=this.shake,h=Math.sin(l*90)*.35+Math.sin(l*37)*.65,d=s[0]-r[0]*o+a[0]*c+t[0]*l*h*.004,u=s[1]-r[1]*o+a[1]*c+e[1]*l*h*.004,f=s[2]-r[2]*o+a[2]*c+t[2]*l*h*.004,m=this.drop*.42,y=Math.cos(m),p=Math.sin(m),g=[e[0]*y+n[0]*p,e[1]*y+n[1]*p,e[2]*y+n[2]*p],x=[n[0]*y-e[0]*p,n[1]*y-e[1]*p,n[2]*y-e[2]*p],M=this.model;M[0]=t[0],M[1]=t[1],M[2]=t[2],M[3]=0,M[4]=g[0],M[5]=g[1],M[6]=g[2],M[7]=0,M[8]=x[0],M[9]=x[1],M[10]=x[2],M[11]=0,M[12]=d,M[13]=u,M[14]=f,M[15]=1}update(t,e){this.shake=Math.max(0,this.shake-t*2.2),this._updateModel()}stats(t,e,{dpr:n=1,sizeMul:s=1.12}={}){let r=new Float32Array(this.raw),o=new Uint8Array(this.raw),a=this.model,c=t.focal(e),l=e*16/9,h=D=>Math.exp(-7.824046+(D&127)/126*5.703782),d=-1/0,u=0,f=0,m=0,y=0,p=0,g=1/0,x=-1/0,M=0,v=0,E=1/0,w=-1/0,_=0,b=[],P=[];for(let D=0,I=0;D<r.length;D+=4,I++){let A=r[D],U=r[D+1],O=r[D+2],B=Qr(A,U,xt.w,xt.h,xt.r);Math.abs(A)>u&&(u=Math.abs(A)),Math.abs(U)>f&&(f=Math.abs(U)),Math.abs(O)>m&&(m=Math.abs(O)),Math.abs(A)>xt.w/2+6e-4&&y++,B>d&&(d=B),B>.001&&p++;let $=a[0]*A+a[4]*U+a[8]*O+a[12],z=a[1]*A+a[5]*U+a[9]*O+a[13],V=a[2]*A+a[6]*U+a[10]*O+a[14],Z=t.project([$,z,V],l,e);if(Z.behind)continue;let ct=c*h(o[I*16+15])/Z.z,Tt;this.dotRatio>0?Tt=Math.min(Math.max(ct*3,ct*1.1),ct*this.dotRatio):Tt=Math.min(Math.max(c*h(o[I*16+15])*2.6/Z.z,1),8),Tt*=s*n*(this.style==="shaded"?1:.46);let Y=c*this.spacing/Z.z,Q=Tt/Y;Q<g&&(g=Q),Q>x&&(x=Q),M+=Q,v++,Tt<E&&(E=Tt),Tt>w&&(w=Tt),_+=Tt,b.push(Q),Q>1.4&&P.length<6&&P.push({local:[A,U,O].map(it=>+it.toFixed(4)),code:o[I*16+15],ratio:+Q.toFixed(3)})}let C={};for(let D of b){let I=D.toFixed(2);C[I]=(C[I]||0)+1}b.sort((D,I)=>D-I);let L=D=>b[Math.min(b.length-1,Math.floor(D*b.length))]||0;return{count:this.rawCount,maxOutsideBody_mm:+(d*1e3).toFixed(3),pointsOutside1mm:p,maxAbsX_mm:+(u*1e3).toFixed(2),maxAbsY_mm:+(f*1e3).toFixed(2),maxAbsZ_mm:+(m*1e3).toFixed(2),pointsBeyondBodyX:y,pointSizePx:{min:+E.toFixed(2),max:+w.toFixed(2),mean:+(_/v).toFixed(2)},sizeOverSpacing:{min:+g.toFixed(3),p50:+L(.5).toFixed(3),p95:+L(.95).toFixed(3),max:+x.toFixed(3)},spacing_mm:this.spacing*1e3,dotRatio:this.dotRatio,rimSize:Yl,rimGain:Kl,viewLocal:jr.map(D=>+D.toFixed(3)),ratioHistogram:C,bigSample:P}}draw(t){this.dissolve>=1||this.cloud.draw({...t,model:this.model,dissolve:this.dissolve,drift:0,wind:0,sizeMul:this.style==="shaded"?1:t.sizeMul,sizeScale:this.style==="shaded"?1:this.style==="noise"?.34:.46,dotRatio:this.style==="shaded"?1.35:0})}};var Ks={origin:[-16,-.5,-23],size:[72,20,54],pitch:.5},[Tn,$i,Ms]=Ks.size,Ma=(i,t,e)=>i+Tn*(t+$i*e);function jd(i){let t=new Float32Array(i),e=new Uint8Array(i),n=new Float32Array(Tn*$i*Ms),s=new Float32Array(Tn*Ms),r=new Uint32Array(Tn*Ms);for(let a=0;a<t.length;a+=4){let c=Math.floor((t[a]+16)*2),l=t[a+1],h=Math.floor((l+.5)*2),d=Math.floor((t[a+2]+23)*2);if(c<0||c>=Tn||d<0||d>=Ms||h<0||h>=$i)continue;let u=a*4,f=e[u+12],m=e[u+13],y=e[u+14],p=e[u+15];if(l>-.42&&l<.1&&(s[c+Tn*d]+=(.213*f+.715*m+.072*y)/255,r[c+Tn*d]++),l<.28||y>m*1.05||Math.min(f,m,y)>196)continue;let g=l>1.35&&m>y*1.1&&m>f*.56,x=f>m*.97&&m>y*.94&&f<156;(g||x)&&(n[Ma(c,h,d)]+=p&128?2:1)}let o=new Float32Array(n.length);for(let a=1;a<Ms-1;a++)for(let c=1;c<$i-1;c++)for(let l=1;l<Tn-1;l++){let h=Ma(l,c,a),d=n[h-Tn]+n[h+Tn]+n[h-1]+n[h+1]+n[h-Tn*$i]+n[h+Tn*$i];d>12&&(o[h]=Math.min(1,Math.log1p(n[h])*.16)*Math.min(1,d/80))}return{density:o,floor:s,counts:r}}function Qd(i,t){let e=new Uint8Array(i.length);for(let n=0;n<Ms;n++)for(let s=0;s<$i;s++)for(let r=0;r<Tn;r++){let o=0;for(let a=.55;a<38;a++){let c=Math.round(r+t[0]*a),l=Math.round(s+t[1]*a),h=Math.round(n+t[2]*a);if(c<0||c>=Tn||l>=$i||h<0||h>=Ms||(o+=i[Ma(c,l,h)]*.53,o>5))break}e[Ma(r,s,n)]=Math.round(255*Math.exp(-o))}return e}var tf=-54*Math.PI/180,$l=31*Math.PI/180,Jl=[Math.cos(tf)*Math.cos($l),Math.sin($l),Math.sin(tf)*Math.cos($l)],O0=`#version 300 es
layout(location=0) in vec2 aPos;
layout(location=1) in vec2 aUv;
out vec2 uv;
void main(){uv=aUv;gl_Position=vec4(aPos,0.,1.);}`,B0=`#version 300 es
precision highp float;
precision highp sampler3D;
in vec2 uv;
out vec4 color;
uniform sampler3D field;
uniform sampler2D depth;
uniform vec3 eye,rightAxis,upAxis,forwardAxis,origin,extent;
uniform vec2 lens;
uniform float amount;
void main(){
  vec3 ray=forwardAxis+(uv.x-.5)*lens.x*rightAxis+(uv.y-.5)*lens.y*upAxis;
  float range=min(23.,texture(depth,uv).r*239.9+.1);
  float stepSize=range/24.;
  float scattering=0.;
  for(int step=0;step<24;step++){
    float distance=(float(step)+.5)*stepSize;
    vec3 pos=eye+ray*distance;
    vec3 coord=(pos-origin)/extent;
    float direct=texture(field,clamp(coord,0.,1.)).r;
    float mist=exp(-max(0.,pos.y-.4)*.28);
    scattering+=exp(-distance*.077)*stepSize*mist*(.0018+.015*direct*direct);
  }
  color=vec4(vec3(1.,.95,.84)*scattering*amount,1.);
}`,ba=class{constructor(t,e,n,s){this.gl=t,this.vao=e,this.rt=new ln(t,2,2,{hdr:!!n.hdr}),this.prog=$e(t,O0,B0),this.u=Je(t,this.prog,["field","depth","eye","rightAxis","upAxis","forwardAxis","origin","extent","lens","amount"]);let r=Qd(jd(s).density,Jl);this.field=t.createTexture(),t.bindTexture(t.TEXTURE_3D,this.field),t.texImage3D(t.TEXTURE_3D,0,t.R8,...Ks.size,0,t.RED,t.UNSIGNED_BYTE,r);for(let o of[t.TEXTURE_WRAP_S,t.TEXTURE_WRAP_T,t.TEXTURE_WRAP_R])t.texParameteri(t.TEXTURE_3D,o,t.CLAMP_TO_EDGE);for(let o of[t.TEXTURE_MIN_FILTER,t.TEXTURE_MAG_FILTER])t.texParameteri(t.TEXTURE_3D,o,t.LINEAR)}resize(t,e){this.rt.resize(Math.max(1,t>>1),Math.max(1,e>>1))}render(t,e,n,s,r){let o=this.gl,a=this.u,{right:c,up:l,fwd:h}=t.basis();return this.rt.bind(),o.disable(o.DEPTH_TEST),o.disable(o.BLEND),o.useProgram(this.prog),o.activeTexture(o.TEXTURE0),o.bindTexture(o.TEXTURE_3D,this.field),o.uniform1i(a.field,0),o.activeTexture(o.TEXTURE1),o.bindTexture(o.TEXTURE_2D,s),o.uniform1i(a.depth,1),o.uniform3fv(a.eye,t.pos),o.uniform3fv(a.rightAxis,c),o.uniform3fv(a.upAxis,l),o.uniform3fv(a.forwardAxis,h),o.uniform3fv(a.origin,Ks.origin),o.uniform3fv(a.extent,Ks.size.map(d=>d*Ks.pitch)),o.uniform2f(a.lens,e/t.focal(n),n/t.focal(n)),o.uniform1f(a.amount,r),Ne(o,this.vao),this.rt.tex}};function k0(i){if(i.byteLength!==21910688)throw new Error("\u4E0D\u662F\u672C\u5E55\u7684\u5B8C\u6574\u70B9\u4E91");return i}async function ef(i){let t=document.querySelector("#pickText"),e=document.querySelector("#pickPct"),n=document.querySelector("#localPick"),s=document.querySelector("#pointFile"),r=l=>new Promise(h=>{t.textContent=l+"\u3000\u8BF7\u9009\u62E9\u672C\u76EE\u5F55\u7684 points.bin",e.textContent="",n.hidden=!1,s.onchange=async()=>{let d=s.files[0];if(d)try{if(d.size!==21910688)throw new Error("\u6587\u4EF6\u5927\u5C0F\u4E0D\u7B26");let u=k0(await d.arrayBuffer());s.onchange=null,n.hidden=!0,h(u)}catch(u){t.textContent=u.message+"\uFF0C\u8BF7\u91CD\u65B0\u9009\u62E9 points.bin",s.value=""}}});if(location.protocol==="file:")return r("\u672C\u5730\u8BD5\u73A9");let o=new AbortController,a,c=()=>{clearTimeout(a),a=setTimeout(()=>o.abort(),2e4)};c();try{let l=await fetch("./points.bin",{signal:o.signal});if(!l.ok)throw new Error("HTTP "+l.status);let h=l.body.getReader(),d=new Uint8Array(21910688),u=0;for(;;){let{done:f,value:m}=await h.read();if(f)break;d.set(m,u),u+=m.length,e.textContent=Math.floor(100*u/21910688)+"%",i(Math.min(.99,u/21910688)),c()}if(u!==21910688)throw new Error("\u70B9\u4E91\u4F20\u8F93\u4E0D\u5B8C\u6574");return d.buffer}catch(l){return o.abort(),r(l.name==="AbortError"?"\u4E0B\u8F7D\u65E0\u54CD\u5E94":l.message)}finally{clearTimeout(a)}}var Sa=class{constructor({el:t,input:e,hintEl:n,camera:s,onSend:r,onTyping:o}){this.el=t,this.input=e,this.hintEl=n,this.camera=s,this.onSend=r,this.onTyping=o,this.anchor=[0,0,0],this.active=!1,this.sent=!1,this.composing=!1,this._lastTyping=0,this._bind()}_bind(){let t=this.input;t.addEventListener("input",()=>{t.classList.toggle("has",t.value.length>0);let e=performance.now();e-this._lastTyping>30&&(this._lastTyping=e,nn(sn.TYPING,{count:t.value.length}),this.onTyping&&this.onTyping(t.value))}),t.addEventListener("compositionstart",()=>{this.composing=!0}),t.addEventListener("compositionend",()=>{this.composing=!1}),t.addEventListener("keydown",e=>{e.key==="Enter"&&(this.composing||e.isComposing||(e.preventDefault(),this.commit()))}),this._windowKey=e=>{!this.active||this.sent||document.activeElement!==t&&(e.metaKey||e.ctrlKey||e.altKey||(t.focus(),e.key.length===1?(t.value+=e.key,t.dispatchEvent(new Event("input",{bubbles:!0})),e.preventDefault()):e.key==="Enter"&&(e.preventDefault(),this.commit())))},window.addEventListener("keydown",this._windowKey)}setAnchor(t){this.anchor=t.slice()}show(){this.active=!0,this.el.setAttribute("aria-hidden","false"),this.el.classList.add("on"),this.el.classList.remove("done"),this.input.disabled=!1,setTimeout(()=>this.focus(),40)}focus(){if(!(!this.active||this.sent))try{this.input.focus({preventScroll:!0})}catch{}}hide(){this.active=!1,this.el.setAttribute("aria-hidden","true"),this.el.classList.remove("on"),this.el.classList.add("done");try{this.input.blur()}catch{}}commit(){if(!this.active||this.sent)return;let t=this.input.value.trim();t&&(this.sent=!0,this.input.disabled=!0,nn(sn.SEND,{text:t}),this.onSend&&this.onSend(t))}update(t,e){let n=this.camera.project(this.anchor,t,e);if(n.behind){this.el.style.display="none";return}this.el.style.display="";let s=e/720*(.32/Math.max(.12,n.z));this.el.style.left=n.x.toFixed(1)+"px",this.el.style.top=n.y.toFixed(1)+"px",this.el.style.transform=`translate(-50%, -50%) scale(${s.toFixed(4)})`}};qs();var nh=.2,Ql=Math.hypot(1,nh),th=[1/Ql,0,nh/Ql],ni=(i,t,e=0)=>[-3.2+nh*i+th[0]*e,t,.796-i+th[2]*e],dn=(i,t,e)=>i+(t-i)*e,ih=i=>Math.max(0,Math.min(1,i)),z0=(i,t,e,n,s)=>dn(dn(dn(i,t,s),dn(t,e,s),s),dn(dn(t,e,s),dn(e,n,s),s),s),eh=(i,t)=>i.map((e,n)=>e-t[n]),nf={arch:[.019,.7],post:[.0125,.56],respond:[.013,.58],plinth:[.0145,.5],ring:[.0075,.46],cornice:[.0075,.4],ridge:[.0065,.32]},to={base:[.017,.66],baseRight:[.0155,.62],springing:[.0125,.55],inner:[.009,.36],high:[.011,.44],mid:[.0095,.38],low:[.0085,.33]},H0=1.5,G0=.4,V0=.04,sf=i=>dn(.73,1,ih((i-1.1)/2));function Zs(i){let t=0;return i.map((e,n)=>(n&&(t+=Math.hypot(...eh(e,i[n-1]))),{p:e,s:t}))}function jl({side:i,offset:t,height:e,width:n,alpha:s,start:r,stations:o=[],approach:a=[]}){let c=new Set(o);for(let d=0;d<=88;d++)c.add(r*Math.pow(80/r,d/88));let l=[...c].sort((d,u)=>d-u),h=Zs(a.concat(l.map(d=>ni(d,e,t))));for(let d=0;d<h.length;d++){let u=l[d-a.length],f=u===void 0||!o.length?1:ih(Math.min(...o.map(m=>Math.abs(m-u)))/.38);h[d].mobility=f*f*(3-2*f)}return{side:i,offset:t,height:e,width:n,alpha:s,samples:h,pinned:o.length}}function W0(i,{span:t,foot:e,spring:n}){let s=t/2,r=sf(t),o=G0*s,a=n+o,c=[];for(let m=0;m<=36;m++)c.push(m*Math.PI/72);let l=c,h=[],d=m=>nf[m][0]*r,u=m=>nf[m][1];function f(m,y,p,g,x,M){let v=Zs(p);h.push({bay:m,part:y,samples:v,width:d(g),alpha:u(g),delay:x,duration:M,length:v[v.length-1].s})}return i.forEach((m,y)=>{let p=(b,P)=>ni(m,P,b),g=1.17+y*.29,x=[p(0,e),p(0,n)],M=[p(t,e),p(t,n)],v=l.map(b=>p(s-s*Math.cos(b),n+s*Math.sin(b))),E=l.map(b=>p(s+s*Math.cos(b),n+s*Math.sin(b))),w=[p(0,e),...v,...E.slice().reverse().slice(1),p(t,e)];f(y,"portal",w,"arch",g,.9);let _=h[h.length-1];_.pieces=[{part:"post-left",samples:Zs(x),width:d("post"),alpha:u("post")},{part:"arch-left",samples:Zs(v),width:d("arch"),alpha:u("arch")},{part:"arch-right",samples:Zs(E),width:d("arch"),alpha:u("arch")},{part:"post-right",samples:Zs(M),width:d("respond"),alpha:u("respond")}],_.capital={left:p(0,a),right:p(t,a)};for(let b of[0,t])f(y,"foot",[ni(m-.095,e,b),ni(m+.095,e,b)],"plinth",g-.12,.24)}),f(0,"ridge",i.map(m=>ni(m,n+s,s)),"ridge",2.06,.86),f(0,"cornice",i.map(m=>ni(m,a,t)),"cornice",2.1,.9),h}function rf(i,t,e={}){let n=new Xs,s=Kr(In.yaw);n.set({yaw:In.yaw+ve.yawOffset,pitch:ve.pitch,fov:ve.fov,pos:[In.pos[0]+s[0]*ve.forward-s[2]*ve.sidewalk,In.pos[1]+ve.eyeH,In.pos[2]+s[2]*ve.forward+s[0]*ve.sidewalk]});let r=ih((i/t-.65)/1.05);function o(D){let I=1.5,A=45;for(let U=0;U<21;U++){let O=(I+A)/2;n.project(ni(O,0),i,t).x<D*i?I=O:A=O}return(I+A)/2}let a=o(dn(.045,.108,r)),c=o(dn(.92,.66,r)),l=(a+.35)/3.7,h=(D,I,A=0)=>ni(dn(a,c,D),I*l,A),d=dn(1.12,3.56,r),u=dn(1.3,3.65,r),f=dn(a*1.02,5.55,r),m=Array.from({length:4},(D,I)=>f+I*u/Ql),y=-.71*l,p=d/2,g=e.archAspect??Rt("archAspect",0),x=H0*d-p;if(g>0)x=g*d-p;else if(i<=t){let D=U=>n.project(ni(m[0],y+U+p,p),i,t).y,I=0,A=8*d;for(let U=0;U<30;U++){let O=(I+A)/2;D(O)>t*V0?I=O:A=O}x=(I+A)/2}let M=y+x,v=sf(d),E=[.83*l,M,-.28*l,y,-.82*l],_=[{name:"high",entry:.055},{name:"springing",entry:-.44,pinned:!0},{name:"mid",entry:-.28},{name:"base",entry:.01,pinned:!0,bearing:!0},{name:"low",entry:.105}].map(({name:D,entry:I,pinned:A,bearing:U},O)=>{let[B,$]=to[D],z=B*v,V=E[O],Z=U?Math.min(a*1.21,f-.18):a*1.21,ct=ni(Z,V),Tt=ni(Z*.71,V),Y=.25*l,Q=Z*.36,it=n.pos[0]-8,gt=n.pos[0]+2;for(let re=0;re<18;re++){let bt=(it+gt)/2;n.project([bt,0,.796-Q],i,t).x<I*i?it=bt:gt=bt}let ot=[[n.pos[0]-.12*l,V,.796-Y],[(it+gt)/2,V,.796-Q],Tt,ct],Lt=Array.from({length:56},(re,bt)=>ot[0].map((jt,Qt)=>z0(jt,ot[1][Qt],ot[2][Qt],ot[3][Qt],bt/56)));return jl({side:"left",offset:0,height:V,width:z,alpha:$,start:Z,approach:Lt,stations:A?m:[]})});_.push(jl({side:"right",offset:d-dn(.2,.97,r),height:y,width:to.inner[0]*v,alpha:to.inner[1],start:1.4}),jl({side:"right",offset:d,height:y,width:to.baseRight[0]*v,alpha:to.baseRight[1],start:1.4,stations:m}));let b=h(-.105,.04,-.42),P=h(-.105,1.19,-.42),C=h(1.39,.02,-.3),L={origin:b,up:eh(P,b),along:eh(C,b),thickness:th.map(D=>D*.51),scale:l};return{point:h,paths:_,marks:W0(m,{span:d,foot:y,spring:M}),frost:L,scale:l,gauge:v,span:d,spring:M,foot:y,radius:p,post:x,stations:m}}function of(i){let t=i.getContext("2d");if(!t)return;i.width=264,i.height=246,t.scale(2,2);let e=new Path2D("M64 88 Q54 94 43 91 L44 87 Q33 87 24 82 L28 78 Q16 73 8 62 L19 63 17 57 31 61 Q26 51 25 46 L18 28 Q31 35 40 38 L40 32 48 41 51 27 54 29 Q58 17 65 3 Q68 19 74 25 L77 21 80 39 Q91 32 99 22 L97 34 105 30 Q101 46 95 54 L104 51 102 57 121 53 Q111 67 101 73 L105 75 90 81 94 84 Q78 90 68 87 Z");t.fillStyle="rgba(255,252,239,.10)",t.fill(e),t.strokeStyle="rgba(255,253,242,.88)",t.lineWidth=.88,t.stroke(e),t.save(),t.clip(e);let n=[65,88];for(let[s,r,o]of[[8,62,10],[18,28,13],[65,3,15],[100,22,12],[121,53,10]]){let a=s-n[0],c=r-n[1],l=Math.hypot(a,c);t.beginPath(),t.moveTo(...n),t.quadraticCurveTo(n[0]+a*.55-2,n[1]+c*.38,s,r),t.strokeStyle="rgba(255,252,239,.9)",t.lineWidth=1.05,t.stroke();for(let h=1;h<10;h++){let d=h/10,u=n[0]+a*d-4*d*(1-d),f=n[1]+c*(.76*d+.24*d*d);for(let m of[-1,1]){let y=o*(.24+.8*Math.sin(Math.PI*d))*(m===1?.9:1),p=u+a*.14-m*c/l*y,g=f+c*.14+m*a/l*y;t.beginPath(),t.moveTo(u,f),t.quadraticCurveTo((u+p)/2,f+c*.09,p,g),t.strokeStyle="rgba(255,252,239,.65)",t.lineWidth=.58,t.stroke()}}}t.restore(),t.beginPath(),t.moveTo(66,86),t.bezierCurveTo(63,96,58,104,46,115),t.strokeStyle="#fffbed",t.lineWidth=1.45,t.stroke()}qs();var $s={on:Rt("lines",1)!==0,speed:Rt("linesSpeed",1),rate:Rt("linesRate",1),size:Rt("linesSize",1),gain:Rt("linesGain",1)},sh=i=>i<0?0:i>1?1:i;function X0(i){let t=i>>>0;return()=>{t=t+1831565813>>>0;let e=t;return e=Math.imul(e^e>>>15,e|1),e^=e+Math.imul(e^e>>>7,e|61),((e^e>>>14)>>>0)/4294967296}}var Ta=class{constructor(t=24301){this.rand=X0(t),this.groups=new Map,this.spawnCount=0}group(t,e){let n=this.groups.get(t);return n?n.cfg=e:(n={id:t,spots:[],cfg:e,next:0,init:!1},this.groups.set(t,n)),n}update(t,e,n,s){let r=this.group(t,e);if(!$s.on)return r.spots.length=0,r.spots;let o=Math.max(0,Math.round(e.count));if(!r.init)for(r.init=!0;r.spots.length<o;)this.spawn(r,n,!0);if(s>0&&s<.8)for(r.next-=s;r.next<=0;)r.spots.length<o&&this.spawn(r,n,!1),r.next=Math.min(4,-Math.log(1-this.rand()+1e-9)/(.22*$s.rate*(e.spawn||1))),r.spots.length>=o&&(r.next=Math.max(r.next,.6));let a=$s.speed*(e.speed||1);for(let c of r.spots){let l=n-c.born;c.u=sh(c.u0+c.wander*Math.sin(l*c.freq*a+c.phase));let h=sh(l/c.attack),d=sh((c.life-l)/Math.max(.4,c.life-c.attack));c.alpha=Math.min(h,d)*(.55+.45*Math.sin(l*c.breathe+c.phase*2)),c.alpha=Math.max(0,c.alpha),c.dim=(c.dim||0)+(c.alpha<.02?s:-s*2),c.dim>1.4&&(c.life=Math.min(c.life,l+.01))}for(let c=r.spots.length-1;c>=0;c--)n-r.spots[c].born>r.spots[c].life&&r.spots.splice(c,1);return r.spots.length<o&&s>0&&this.rand()<.02*$s.rate&&this.spawn(r,n,!1),r.spots}spawn(t,e,n){let s=this.rand,r=t.cfg,o=(r.life||9)*(.7+s()*.7),a={u0:s(),u:s(),wander:(r.wander||.16)*(.4+s()*1.2),freq:(r.wanderFreq||.1)*(.6+s()*.9),phase:s()*Math.PI*2,breathe:.35+s()*.5,size:(r.size||.055)*$s.size*(.65+s()*.85),amp:$s.gain*(.7+s()*.5),born:n?e-s()*(r.life||9)*.6:e,attack:.6+s()*1.4,life:Math.max(2.2,o),alpha:0,heavy:s()<.18};return t.spots.push(a),this.spawnCount++,a}};function rh(i){let t=[0];for(let e=1;e<i.length;e++){let n=i[e].x-i[e-1].x,s=i[e].y-i[e-1].y;t.push(t[e-1]+Math.hypot(n,s))}return t}var Ji=(i,t,e)=>Math.min(e,Math.max(t,i)),q0=typeof location<"u"&&/[?&]spotAll=1/.test(location.search);function Y0(i=96){let t=document.createElement("canvas");t.width=t.height=i;let e=t.getContext("2d"),n=e.createRadialGradient(i/2,i/2,0,i/2,i/2,i/2);return n.addColorStop(0,"rgba(255,255,255,1)"),n.addColorStop(.35,"rgba(255,252,240,0.55)"),n.addColorStop(1,"rgba(255,246,226,0)"),e.fillStyle=n,e.fillRect(0,0,i,i),t}function af(i,t,e){let n=t[t.length-1]||1,s=Ji(e,0,n),r=0,o=t.length-1;for(;r+1<o;){let d=r+o>>1;t[d]<=s?r=d:o=d}let a=i[r],c=i[Math.min(i.length-1,r+1)],l=Math.max(1e-6,t[r+1]-t[r]),h=Ji((s-t[r])/l,0,1);return{x:a.x+(c.x-a.x)*h,y:a.y+(c.y-a.y)*h}}var wa=class{constructor(t,e){this.canvas=document.createElement("canvas"),this.canvas.className="light-sheet",this.canvas.setAttribute("aria-hidden","true"),e&&e.parentNode===t?t.insertBefore(this.canvas,e):t.append(this.canvas),this.ctx=this.canvas.getContext("2d"),this.core=Y0(96),this.w=0,this.h=0,this.dpr=1}resize(t,e,n=1){this.w=t,this.h=e,this.dpr=n,this.canvas.width=Math.max(1,Math.round(t*n)),this.canvas.height=Math.max(1,Math.round(e*n)),this.ctx.setTransform(n,0,0,n,0,0)}begin(){let{ctx:t}=this;t.setTransform(this.dpr,0,0,this.dpr,0,0),t.clearRect(0,0,this.w,this.h),t.globalCompositeOperation="lighter"}drawSpots(t,e,n,s,r={}){if(!t||t.length<2||!n||!n.length)return;let o=e[e.length-1]||1,a=r.vis0??0,c=r.vis1??1,l=r.gain??1,h=r.limit??1,d=Ji(s*1.2+.8,1.2,5.5)*(r.thickness??1);for(let u of n){if(u.alpha<=.012||u.u>h)continue;let f=Math.min(1,Math.max(0,(h-u.u)/.12)),y=(a+(c-a)*u.u)*o,p=Ji(u.size*o*1.2,3,o*.06)*(r.length??1);if(r.maxHalf&&(p=Math.min(p,r.maxHalf)),p<4)continue;let g=Math.min(d*(u.heavy?1.7:1)*(.75+u.size*6),p/1.6),x=Ji(q0?u.amp*l:u.alpha*u.amp*l,0,1)*f*(r.fade??1)*(r.spotFade?r.spotFade(u.u):1);this.spindle(t,e,y,p,g*2.6,x*.3),this.spindle(t,e,y,p,g,x*.95);let M=af(t,e,y),v=Math.max(1.2,g*.55);this.ctx.save(),this.ctx.globalAlpha=Ji(x*.7,0,1),this.ctx.drawImage(this.core,M.x-v,M.y-v,v*2,v*2),this.ctx.restore()}}spindle(t,e,n,s,r,o){let{ctx:a}=this,c=10,l=[];for(let p=0;p<=c;p++){let g=p/c;l.push(af(t,e,n-s+2*s*g))}let h=r*.5,d=[],u=[];for(let p=0;p<=c;p++){let g=p/c,x=l[Math.max(0,p-1)],M=l[Math.min(c,p+1)],v=M.x-x.x,E=M.y-x.y,w=Math.hypot(v,E)||1;v/=w,E/=w;let _=h*Math.pow(Math.sin(Math.PI*Ji(g,0,1)),.85);d.push({x:l[p].x-E*_,y:l[p].y+v*_}),u.push({x:l[p].x+E*_,y:l[p].y-v*_})}a.save(),a.beginPath(),a.moveTo(d[0].x,d[0].y);for(let p=1;p<=c;p++)a.lineTo(d[p].x,d[p].y);for(let p=c;p>=0;p--)a.lineTo(u[p].x,u[p].y);a.closePath();let f=l[0],m=l[c],y=a.createLinearGradient(f.x,f.y,m.x,m.y);y.addColorStop(0,"rgba(255,252,240,0)"),y.addColorStop(.32,"rgba(255,252,240,"+(o*.45).toFixed(3)+")"),y.addColorStop(.5,"rgba(255,255,250,"+o.toFixed(3)+")"),y.addColorStop(.68,"rgba(255,252,240,"+(o*.45).toFixed(3)+")"),y.addColorStop(1,"rgba(255,252,240,0)"),a.fillStyle=y,a.fill(),a.restore()}end(){this.ctx.globalCompositeOperation="source-over"}};var Js=(i,t)=>[i[0]-t[0],i[1]-t[1],i[2]-t[2]],js=(i,t)=>[i[0]+t[0],i[1]+t[1],i[2]+t[2]],Ln=(i,t)=>[i[0]*t,i[1]*t,i[2]*t],ji=(i,t)=>i[0]*t[0]+i[1]*t[1]+i[2]*t[2],eo=(i,t)=>[i[1]*t[2]-i[2]*t[1],i[2]*t[0]-i[0]*t[2],i[0]*t[1]-i[1]*t[0]],Qs=i=>{let t=Math.hypot(i[0],i[1],i[2])||1;return Ln(i,1/t)},K0=i=>i<0?0:i>1?1:i,cf=i=>{let t=K0(i);return t*t*(3-2*t)},Z0=(i,t,e)=>{let n=Math.cos(e),s=Math.sin(e),r=eo(t,i),o=ji(t,i)*(1-n);return[i[0]*n+r[0]*s+t[0]*o,i[1]*n+r[1]*s+t[1]*o,i[2]*n+r[2]*s+t[2]*o]},$0=(i,t,e)=>{if(!i)return 1e9;let n=0,s=0,r=1e9;for(let o=0;o<4;o++){let a=i[o],c=i[(o+1)%4],l=c[0]-a[0],h=c[1]-a[1],d=l*l+h*h||1,u=Math.max(0,Math.min(1,((t-a[0])*l+(e-a[1])*h)/d)),f=t-(a[0]+l*u),m=e-(a[1]+h*u);r=Math.min(r,Math.hypot(f,m));let y=l*(e-a[1])-h*(t-a[0]);y>1e-6?n++:y<-1e-6&&s++}return n&&s?r:0},J0=i=>{let[t,e,n,s,r,o,a,c,l]=i,h=r*l-o*c,d=-(s*l-o*a),u=s*c-r*a,f=t*h+e*d+n*u;if(Math.abs(f)<1e-12)return null;let m=1/f;return[h*m,-(e*l-n*c)*m,(e*o-n*r)*m,d*m,(t*l-n*a)*m,-(t*o-n*s)*m,u*m,-(t*c-e*a)*m,(t*r-e*s)*m]},Wn={margin:10,reach:26,hysteresis:1.6,releaseDelay:.8,release:.5,attack:.34,maxTilt:5,follow:.09,tiltTau:.07,float:.062,rise:.016,handoff:.03},Ea={x:-1e4,y:-1e4,seen:!1};typeof window<"u"&&window.addEventListener("pointermove",i=>{Ea.x=i.clientX,Ea.y=i.clientY,Ea.seen=!0},{passive:!0});var Aa=class{constructor(t){this.title=t,this.el=t.el,this.cards=[],this.enabled=!1,this.mouse=Ea}layout(t,e,n,s,r,o,a,c){this.paperW=a,this.paperH=c,this.enabled=!1;for(let u of this.cards)u.el.remove();this.cards=[];let l="http://www.w3.org/2000/svg",h=n[0],d=n[1];for(let u=0;u<t.length;u++){let f=t[u],m=Wn.margin,y={x:f.x-m,y:f.y-m,w:f.w+2*m,h:f.h+2*m},p=document.createElement("div");p.className="glyph-card",p.style.width=y.w+"px",p.style.height=y.h+"px";let g=document.createElement("div");g.style.cssText="position:absolute;left:0;top:0;width:"+a+"px;height:"+c+"px;transform-origin:0 0;transform:translate("+-y.x+"px,"+-y.y+"px)";let x=document.createElementNS(l,"svg");x.setAttribute("viewBox","0 0 "+h+" "+d),x.setAttribute("width",s),x.setAttribute("height",r),x.style.cssText="position:absolute;left:"+o.x+"px;top:"+o.y+"px;overflow:visible";let M=document.createElementNS(l,"g");M.setAttribute("transform",e[u].transform);let v=document.createElementNS(l,"text");v.setAttribute("x",e[u].x),v.setAttribute("y",e[u].y),v.setAttribute("text-anchor","middle"),v.textContent=e[u].ch,M.append(v),x.append(M),g.append(x),p.append(g),this.el.append(p),this.cards.push({i:u,el:p,g:M,t:v,rect:f,win:y,cx:y.x+y.w/2,cy:y.y+y.h/2,w:0,age:0,nearAt:-9,tilt:0,dist:1e9})}this.enabled=!0}weight(){let t=0;for(let e of this.cards)t=Math.max(t,e.w);return t}update(t){if(!this.enabled)return;let{camera:e,W:n,H:s,time:r,dt:o,corners:a,map:c,ink:l}=t,h=ys(this.paperW,this.paperH,a),d=h?h.length===9?h:[h[0],h[1],h[2],h[3],h[4],h[5],h[6],h[7],1]:null,u=d&&J0(d),f=this.mouse,m=(x,M)=>{if(!u)return null;let v=u[0]*x+u[1]*M+u[2],E=u[3]*x+u[4]*M+u[5],w=u[6]*x+u[7]*M+u[8];return Math.abs(w)<1e-9?null:{x:v/w,y:E/w}},y=f.seen?m(f.x,f.y):null,p=y?c(Math.max(-400,Math.min(this.paperW+400,y.x)),Math.max(-400,Math.min(this.paperH+400,y.y))):null,g=Wn.maxTilt*Math.PI/180;for(let x of this.cards){let M=e.project(c(x.cx,x.cy),n,s);x.screen=[M.x,M.y],x.dist=f.seen?$0(x.lastQuad,f.x,f.y):1e9,x.lastQuad||(x.dist=f.seen?Math.hypot(f.x-M.x,f.y-M.y):1e9),x.dist<Wn.reach*(x.w>0?Wn.hysteresis:1)?(x.nearAt=r,x.w=Math.min(1,x.w+o/Wn.attack)):r-x.nearAt>Wn.releaseDelay&&(x.w=Math.max(0,x.w-o/Wn.release)),x.w<=1e-4?(x.w=0,x.age=0):x.age+=o;let E=cf(x.w),w=c(x.cx,x.cy),_=Ln(Js(c(x.cx+1,x.cy),c(x.cx-1,x.cy)),.5),b=Ln(Js(c(x.cx,x.cy+1),c(x.cx,x.cy-1)),.5),P=Qs(eo(_,b));ji(P,Js(e.pos,w))<0&&(P=Ln(P,-1));let C=Qs(_),L=Qs(eo(P,C)),D=P,I=0;if(p){let Y=Js(p,w),Q=Math.hypot(Y[0],Y[1],Y[2]);if(Q>1e-6){let it=Ln(Y,1/Q),gt=1-Math.exp(-o/Math.max(.001,Wn.follow));x.aimDir=x.aimDir?Qs(js(x.aimDir,Ln(Js(it,x.aimDir),gt))):it;let ot=Math.acos(Math.max(-1,Math.min(1,ji(P,x.aimDir))));I=Math.min(g,ot)*E}}let A=1-Math.exp(-o/Math.max(.001,Wn.tiltTau));if(x.tiltNow=x.tiltNow==null?I:x.tiltNow+(I-x.tiltNow)*A,x.tiltNow>1e-4&&x.aimDir){let Y=eo(P,x.aimDir);Math.hypot(Y[0],Y[1],Y[2])>1e-6&&(D=Z0(P,Qs(Y),x.tiltNow))}x.tilt=Math.acos(Math.max(-1,Math.min(1,ji(P,D))))*180/Math.PI;let U=Qs(Js(C,Ln(D,ji(C,D)))),O=eo(D,U),B=Y=>js(js(Ln(U,ji(Y,C)),Ln(O,ji(Y,L))),Ln(D,ji(Y,P))),$=Ln(D,Wn.float*E);$[1]+=Wn.rise*E;let z=x.win.w/2,V=x.win.h/2,Z=[];for(let[Y,Q]of[[-1,-1],[1,-1],[1,1],[-1,1]]){let it=js(js(w,B(js(Ln(_,z*Y),Ln(b,V*Q)))),$),gt=e.project(it,n,s);Z.push([gt.x,gt.y])}x.lastQuad=Z;let ct=ys(x.win.w,x.win.h,Z);x.el.style.transform=ct?"matrix3d("+[ct[0],ct[3],0,ct[6],ct[1],ct[4],0,ct[7],0,0,1,0,ct[2],ct[5],0,1].join(",")+")":"none";let Tt=cf(Math.min(1,x.w/Math.max(1e-4,Wn.handoff)));x.el.style.opacity=(l*Tt).toFixed(4),x.el.style.visibility=Tt>.001?"visible":"hidden",x.paperG&&(x.paperG.style.opacity=(1-Tt).toFixed(4))}}state(){return this.cards.map(t=>({ch:t.t.textContent,w:+t.w.toFixed(3),tiltDeg:+t.tilt.toFixed(2),screen:t.screen?[+t.screen[0].toFixed(1),+t.screen[1].toFixed(1)]:null,distPx:Math.round(t.dist),quad:t.el.style.transform.slice(0,24)}))}};var j0="http://www.w3.org/2000/svg";var lf=(i,t,e=1.6)=>{let n=0;for(let s of i||[]){let r=t-s.time;r<0||(n=Math.max(n,Math.min(1,s.power/3)*Math.exp(-r/e)))}return n},Me={line:{countLeft:9,countRight:6,speed:.85,size:.03,life:11,wander:.24,spawn:2.8,gain:1.1,base:.12},mark:{longCount:4,shortCount:3,speed:.7,longSize:.05,shortSize:.1,life:10,wander:.22,spawn:1.8,gain:1.2,thickness:.9,base:.14},hover:{gain:6,basePulse:.02,tau:1.6}},Q0=[["M46 10L53 19","M10 28H88","M22 46H77V77Q77 81 67 79","M22 46V81","M50 31V92"],["M11 33H89","M7 59H93","M37 12V47Q38 73 21 90","M66 11V91"],["M18 34L20 49","M33 30L25 44","M26 12V54Q26 77 9 88","M24 62L35 78","M41 18V88","M42 18H89V88","M48 45H82","M65 29Q65 63 49 72","M65 51L79 70","M42 84H88"],["M23 32Q22 45 15 51","M82 26Q77 38 68 44","M52 10Q55 66 12 89","M52 45Q60 73 89 89"]],xe=i=>document.createElementNS(j0,i),tg=i=>Math.min(1,Math.max(0,i)),Dn=i=>{let t=tg(i);return t*t*(3-2*t)};function eg(i,t,e,n,s,r,o){let a=s.map(l=>{let h=t.project(l,e,n);return[h.x,h.y]}),c=ys(r,o,a);c&&(i.style.transform="matrix3d("+[c[0],c[3],0,c[6],c[1],c[4],0,c[7],0,0,1,0,c[2],c[5],0,1].join(",")+")")}function ng(i,t,e,n,s=0){let r=i.length*Dn((n-i.delay)/i.duration);if(r<=0){i.path.setAttribute("d",""),i.glint&&i.glint.setAttribute("d","");return}i.hits=(i.hits||[]).filter(m=>s-m.time<2.3);let o=[];for(let m=0;m<i.samples.length;m++){let y=i.samples[m];if(y.s<=r){o.push(t(y));continue}let p=i.samples[m-1],g=(r-p.s)/(y.s-p.s);o.push(t({p:p.p.map((x,M)=>x+(y.p[M]-x)*g)}));break}let a=[],c=[],l=lf(i.hits,s,Me.hover.tau),h="",d=[],u=[],f=()=>{d.length>1&&(h+="M"+d.concat(u.reverse()).join("L")+"Z"),d=[],u=[]};for(let m=0;m<o.length;m++){let y=o[m],p=o[Math.max(0,m-1)],g=o[Math.min(m+1,o.length-1)],x=Math.hypot(y.x-p.x,y.y-p.y)||1,M=Math.hypot(g.x-y.x,g.y-y.y)||1,v=(p.y-y.y)/x,E=(y.x-p.x)/x,w=(y.y-g.y)/M,_=(g.x-y.x)/M,b=0,P=0;for(let O of i.hits){let B=s-O.time,$=Math.abs(y.s-O.s)-B*3.8,z=Math.exp(-1.65*B-$*$/.48);b+=.01*O.power*z*Math.cos($*6),P=Math.max(P,z*Math.min(1,O.power*.22))}let C=b*e/Math.max(.5,y.z),L=y.x+v*C,D=y.y+E*C,I=e*i.width/(2*y.z*Math.max(.5,1+v*w+E*_)),A=(v+w)*I,U=(E+_)*I;if(a.push((L+A).toFixed(2)+" "+(D+U).toFixed(2)),c.push((L-A).toFixed(2)+" "+(D-U).toFixed(2)),P>.045){let O=1.6*P;d.push((L+A*O).toFixed(2)+" "+(D+U*O).toFixed(2)),u.push((L-A*O).toFixed(2)+" "+(D-U*O).toFixed(2))}else d.length&&f()}f(),i.path.setAttribute("d","M"+a.concat(c.reverse()).join("L")+"Z"),i.glint&&i.glint.setAttribute("d",h),i.path.style.opacity=(i.alpha*(Me.mark.base+(1-Me.mark.base)*Math.min(1,l))).toFixed(3)}function ig(i,t,e){let n=!1,s=!1;for(let r=0;r<4;r++){let o=e[r],a=e[(r+1)%4],c=(a.x-o.x)*(t-o.y)-(a.y-o.y)*(i-o.x);c<0?n=!0:c>0&&(s=!0)}return!(n&&s)}var Ra=class{constructor(t){this.el=t,this.paper=t.querySelector("#inscription"),of(t.querySelector(".leaf-print")),this.colophon=t.querySelector(".colophon"),this.credits=[...this.colophon.children],new ResizeObserver(()=>{this.creditBounds=null}).observe(this.colophon),this.folio=t.querySelector(".folio"),this.print=t.querySelector("#print-photo");let e=this.face=this.paper.querySelector("svg");this.footer=this.paper.querySelector("footer"),this.frostOff=new URLSearchParams(location.search).get("frost")==="0",this.frostOff&&document.body.classList.add("frost-off"),this.strokes=[];let n=0,s=xe("defs");e.append(s),this.characters=[],Q0.forEach((r,o)=>{let a=xe("mask"),c=xe("text"),l=xe("rect"),h="avenue-ink-"+o;a.id=h,a.setAttribute("maskUnits","userSpaceOnUse"),a.setAttribute("x",0),a.setAttribute("y",0),a.setAttribute("width",100),a.setAttribute("height",100);for(let u of r){let f=xe("path");f.setAttribute("d",u),f.setAttribute("pathLength","1"),f.setAttribute("stroke-width","24"),f.style.strokeDashoffset=1,a.append(f),this.strokes.push({path:f,delay:n++*.078+o*.13})}l.setAttribute("width",100),l.setAttribute("height",100),l.setAttribute("fill","white"),l.style.opacity=0,a.append(l),s.append(a),c.setAttribute("x",50),c.setAttribute("y",85),c.setAttribute("text-anchor","middle"),c.textContent="\u5E02\u4E95\u70DF\u706B"[o],c.setAttribute("mask","url(#"+h+")");let d=xe("g");d.append(c),e.append(d),this.characters.push({character:d,finish:l,delay:n*.078+o*.13+.52})}),this.strings=t.querySelector("#strings"),this.cardsOn=new URLSearchParams(location.search).get("cards")!=="0",this.cards=this.cardsOn?new Aa(this):null,this.cardsOn&&(window.__cards=this.cards),window.addEventListener("pointermove",r=>this.pluck(r))}pluck(t){if(this.el.hidden)return;let e=t.timeStamp,n=this.pointer;if(this.pointer=[t.clientX,t.clientY,e],!n||e-n[2]>160)return;let s=Math.hypot(t.clientX-n[0],t.clientY-n[1])/Math.max(1,e-n[2]);for(let r of this.lines??[])if(!(this.clock-(r.last??-10)<.16))for(let o=1;o<r.count;o++){let a=r.screen[o-1],c=r.screen[o],l=c.x-a.x,h=c.y-a.y,d=(g,x)=>l*(x-a.y)-h*(g-a.x),u=d(n[0],n[1]),f=d(t.clientX,t.clientY);if(u*f>0||u===f)continue;let m=u/(u-f),y=((n[0]+m*(t.clientX-n[0])-a.x)*l+(n[1]+m*(t.clientY-n[1])-a.y)*h)/(l*l+h*h||1);if(y<0||y>1)continue;if(r.side==="right"){let g=a.x+y*l,x=a.y+y*h,M=this.creditBounds;if(ig(g,x,this.titleBounds)||M&&g>=M.left&&x>=M.top&&g<=M.right&&x<=M.bottom)continue}let p=a.s+y*(c.s-a.s);r.hits.push({s:p,time:this.clock,power:Math.min(9,1+s*3)}),r.last=this.clock;break}for(let r of this.marks??[])if(!(!r.screen||this.clock-(r.last??-10)<.16))for(let o=1;o<r.screen.length;o++){let a=r.screen[o-1],c=r.screen[o],l=c.x-a.x,h=c.y-a.y,d=(g,x)=>l*(x-a.y)-h*(g-a.x),u=d(n[0],n[1]),f=d(t.clientX,t.clientY);if(u*f>0||u===f)continue;let m=u/(u-f),y=((n[0]+m*(t.clientX-n[0])-a.x)*l+(n[1]+m*(t.clientY-n[1])-a.y)*h)/(l*l+h*h||1);if(y<0||y>1)continue;let p=a.s+y*(c.s-a.s);(r.hits=r.hits||[]).push({s:p,time:this.clock,power:Math.min(9,1+s*3)}),r.last=this.clock;break}}setPhoto(t){this.print.src=t,this.print.parentElement.hidden=!1}show(t,e,n){this.start=t,this.el.hidden=!1,this.el.querySelector("#print-reply").textContent=e,this.footer.textContent=n,nn(sn.TITLE,{})}layout(t,e){this.maskRect=null,this.width=t,this.height=e,this.vertical=t/e<=.82,this.paper.classList.toggle("vertical",this.vertical),this.face.setAttribute("viewBox",this.vertical?"0 0 206 202":"0 0 428 100");let n=[0,83,182,296,428];if(this.characters.forEach(({character:m},y)=>{let p=this.vertical?`translate(${y<2?106:0},${y%2*102})`:`translate(${n[y]},0) scale(${(n[y+1]-n[y])*.0096},1)`;m.setAttribute("transform",p)}),this.curb=rf(t,e),this.cards){let m=this.face,y=this.vertical?218:480,p=this.vertical?228:160,g=this.paper.style.transform;this.paper.style.transform="none";let x=this.paper.getBoundingClientRect(),M=m.getBoundingClientRect(),v=(m.getAttribute("viewBox")||"0 0 428 100").split(/\s+/).map(Number),E=this.characters.map(({character:_})=>{let b=_.querySelector("text"),P=b.getBoundingClientRect();return{x:P.left-x.left,y:P.top-x.top,w:P.width,h:P.height,transform:_.getAttribute("transform"),tx:b.getAttribute("x"),ty:b.getAttribute("y"),ch:b.textContent}}),w=E.map(_=>({x:_.x,y:_.y,w:_.w,h:_.h}));this.paper.style.transform=g,w.every(_=>_.w>1&&_.h>1)&&(this.cards.layout(w,E.map(_=>({transform:_.transform,x:_.tx,y:_.ty,ch:_.ch})),[v[2],v[3]],M.width,M.height,{x:M.left-x.left,y:M.top-x.top},y,p),this.cards.cards.forEach((_,b)=>{_.paperG=this.characters[b].character}),this.cards.paperW=y,this.cards.paperH=p)}this.strings.replaceChildren();let s=xe("mask"),r=xe("rect");s.id="right-curb-clearance",s.setAttribute("maskUnits","userSpaceOnUse");for(let m of[s,r])m.setAttribute("x",0),m.setAttribute("y",0),m.setAttribute("width",t),m.setAttribute("height",e);r.setAttribute("fill","white"),this.titleHole=xe("polygon"),this.creditHole=xe("rect");let o=xe("filter"),a=xe("feGaussianBlur");o.id="credit-feather",a.setAttribute("stdDeviation","4"),o.append(a),this.creditHole.setAttribute("filter","url(#credit-feather)"),s.append(r,this.titleHole,this.creditHole);let c=s.cloneNode(!1);c.id="arcade-clearance",this.ribVeil=xe("polygon"),this.ribVeil.setAttribute("fill","#898989");let l=xe("use");this.creditHole.id="curb-credit-hole",l.setAttribute("href","#curb-credit-hole"),c.append(r.cloneNode(!1),this.ribVeil,l);let h=xe("defs"),d=xe("g"),u=xe("g");h.append(o,s,c),this.strings.append(h);let f=xe("g");f.id="curb-lines",this.live=f,this.strings.append(f),f.append(u),u.classList.add("arcade"),u.setAttribute("mask","url(#arcade-clearance)"),d.setAttribute("mask","url(#right-curb-clearance)"),this.creditBounds=null,this.lines=this.curb.paths.map((m,y)=>{let p=xe("path"),g=xe("path");return g.classList.add("resonance"),p.classList.add("curb-"+m.side),(m.side==="right"?d:f).append(p,g),{...m,path:p,glint:g,screen:[],hits:[],count:0,depthPrev:.5}}),this.spots=this.spots||new Ta(24301),this.light=this.light||new wa(this.el,this.paper),this.lightDpr=Math.min(2,window.devicePixelRatio||1),(this.lightW!==t||this.lightH!==e||this.lightD!==this.lightDpr)&&(this.lightW=t,this.lightH=e,this.lightD=this.lightDpr,this.light.resize(t,e,this.lightDpr)),f.append(d),this.marks=this.curb.marks.map((m,y)=>{let p=xe("path"),g=xe("path");g.classList.add("resonance"),u.append(p,g),p.classList.add("curb-mark",m.part),p.style.opacity=m.alpha*Me.mark.base;let x={...m,path:p,glint:g,hits:[],last:-10};if(m.part==="portal"){let M=xe("mask"),v=xe("linearGradient"),E=xe("rect");M.id="portal-fade-"+y,M.setAttribute("maskUnits","userSpaceOnUse");for(let[C,L]of Object.entries({x:0,y:0,width:t,height:e}))M.setAttribute(C,L);v.id="portal-fade-grad-"+y,v.setAttribute("gradientUnits","userSpaceOnUse"),v.setAttribute("x1",0),v.setAttribute("y1",0),v.setAttribute("x2",0),v.setAttribute("y2",1);let w=xe("stop"),_=xe("stop");w.setAttribute("offset","0"),w.setAttribute("stop-color","black"),_.setAttribute("offset","1"),_.setAttribute("stop-color","white"),v.append(w,_),E.setAttribute("x",0),E.setAttribute("y",0),E.setAttribute("width",t),E.setAttribute("height",e),E.setAttribute("fill","url(#"+v.id+")"),M.append(E),h.append(M,v),p.setAttribute("mask","url(#"+M.id+")"),g.setAttribute("mask","url(#"+M.id+")");let b=m.pieces&&m.pieces[0],P=b&&b.samples.length?b.samples[b.samples.length-1].s:1;x.fadeMask=M,x.fadeGrad=v,x.fadeS=Math.max(.2,P*.18)}return x})}frostShapes(t){if(!t)return;if(this.frostLayer=t,this.frostOff||this.el.hidden){t.remove("title");return}let e=this.clock-this.start;if(e<2.6){t.remove("title");return}let n=this.vertical,s=n?218:480,r=n?228:160,o=n?206:428,a=n?202:100,c=this.face;if(!this.maskRect){let M=this.paper.style.transform;this.paper.style.transform="none";let v=this.paper.getBoundingClientRect(),E=c.getBoundingClientRect();this.maskRect={x:E.left-v.left,y:E.top-v.top,w:E.width,h:E.height},this.paper.style.transform=M}let l=this.maskRect.x,h=this.maskRect.y;window.__maskRect=this.maskRect;let d=this.maskRect.w,u=this.maskRect.h,f=2,m=[l,h,d,u,f].map(M=>M.toFixed(2)).join(",");if(!this.frostMaskImg||this.frostMaskLayout!==(n?"v":"h")||this.frostMaskKey!==m){this.frostMaskLayout=n?"v":"h",this.frostMaskKey=m;let M=getComputedStyle(c.querySelector("text")),v=this.characters.map(({character:_})=>{let b=_.querySelector("text");return'<g transform="'+_.getAttribute("transform")+'"><text x="'+b.getAttribute("x")+'" y="'+b.getAttribute("y")+'" text-anchor="middle" fill="#fff">'+b.textContent+"</text></g>"}).join(""),E='<svg xmlns="http://www.w3.org/2000/svg" width="'+d*f+'" height="'+u*f+'" viewBox="0 0 '+o+" "+a+'"><style>text{font:600 92px '+M.fontFamily.replace(/"/g,"'")+";}</style>"+v+"</svg>",w=new Image;w.src="data:image/svg+xml;charset=utf-8,"+encodeURIComponent(E),this.frostMaskImg=w,window.__frostMaskState={markupLen:E.length,src:w.src.slice(0,40)},w.onload=()=>{window.__frostMaskState.loaded=!0,window.__frostMaskState.nw=w.naturalWidth},w.onerror=()=>{window.__frostMaskState.error=!0}}let y=this.frostMaskImg,p=Dn((e-2.6)/.6),x=!!!(y&&y.complete&&y.naturalWidth>0);t.set("title",{size:[s,r],quad:this.frostCorners,rebuild:x,opacity:1*p,milk:.14,scale:f,draw:(M,v,E,w)=>{!y.complete||!y.naturalWidth||M.drawImage(y,l*w,h*w,d*w,u*w)}})}update(t,e,n,s){this.clock=s,this.flowTick=(this.flowTick||0)+1;let r=this.flowTick,o=s-this.start;(this.width!==e||this.height!==n)&&this.layout(e,n);let a=Math.sin(o*.61)*.014,c=(x,M)=>this.curb.point(x,M+a,Math.sin(o*.41)*.012),l=this.vertical?1.11:1.21,h=this.vertical?-.96:-.91;if(this.frostCorners=[c(0,l),c(1,l),c(1,h),c(0,h)].map(x=>{let M=t.project(x,e,n);return[M.x,M.y]}),eg(this.paper,t,e,n,[c(0,l),c(1,l),c(1,h),c(0,h)],this.vertical?218:480,this.vertical?228:160),this.cards&&this.cards.enabled){let x=this.vertical?218:480,M=this.vertical?228:160;this.cards.update({camera:t,W:e,H:n,time:s,dt:Math.max(0,Math.min(.5,s-(this.lastTime??s))),corners:this.frostCorners,ink:this.inkOpacity??1,map:(v,E)=>c(v/x,l+E/M*(h-l))})}this.titleBounds=[c(-.015,l+.035),c(1.02,l+.035),c(1.02,h-.035),c(-.015,h-.035)].map(x=>t.project(x,e,n));let d=this.titleBounds.map(({x,y:M})=>x.toFixed(2)+","+M.toFixed(2)).join(" ");if(this.titleHole.setAttribute("points",d),this.ribVeil.setAttribute("points",d),!this.creditBounds){let x=this.colophon.getBoundingClientRect(),M=8;this.creditBounds={left:x.left-M,top:x.top-M,right:x.right+M,bottom:x.bottom+M};for(let[v,E]of Object.entries({x:x.x-M,y:x.y-M,width:x.width+2*M,height:x.height+2*M}))this.creditHole.setAttribute(v,E)}this.settled||(this.strokes.forEach(({path:x,delay:M})=>x.style.strokeDashoffset=1-Dn((o-.44-M)/.49)),this.characters.forEach(({finish:x,delay:M})=>x.style.opacity=Dn((o-.25-M)/.37)),this.inkOpacity=Dn((o-.26)/.82),this.el.style.setProperty("--ink",this.inkOpacity),this.footer.style.opacity=Dn((o-2.94)/1.12),this.folio.style.opacity=Dn((o-2.6)/1.55),this.folio.style.setProperty("--impress",Dn((o-2.4)/1.6)*130-15+"%"),this.el.style.setProperty("--develop",Dn((o-3.65)/1.55)),this.credits.forEach((x,M)=>{let v=Dn((o-3.7-M*.46)/1.05);x.style.opacity=v,x.style.transform=`translateY(${(1-v)*6}px)`}),this.settled=o>5.8);let u=t.focal(n),f=t.basis(),m=t.pos,y=({p:x,s:M})=>{let v=x[0]-m[0],E=x[1]-m[1],w=x[2]-m[2],_=P=>P[0]*v+P[1]*E+P[2]*w,b=_(f.fwd);return{x:e*.5+u*_(f.right)/b,y:n*.5-u*_(f.up)/b,z:b,s:M}},p=Math.max(0,Math.min(.5,s-(this.lastTime??s))),g=Dn((o-.15)/1.15);if(this.lastTime=s,this.light&&this.light.begin(),this.lines.forEach((x,M)=>{x.hits=x.hits.filter(it=>s-it.time<2.3),x.screen=x.samples.map(y),x.count=1+Math.floor(Dn((o-M*.075)/1.58)*(x.screen.length-1));let v=this.spots.update("line"+M,{count:M<5?Me.line.countLeft:Me.line.countRight,speed:Me.line.speed,size:Me.line.size,life:Me.line.life,wander:Me.line.wander,spawn:Me.line.spawn},s,p),E=x.screen.map(it=>({x:it.x,y:it.y})),w=rh(E),_=w[w.length-1]||1,b=-1,P=-1;for(let it=0;it<E.length;it++){let gt=E[it];gt.x>-40&&gt.x<e+40&&gt.y>-40&&gt.y<n+40&&(b<0&&(b=it),P=it)}let C=b<0?0:w[b]/_,L=P<0?1:w[P]/_,D=x.screen[x.screen.length>>1],I=u*x.width/(2*Math.max(.5,D?D.z:8)),A=(x.count-1)/Math.max(1,x.screen.length-1),U=L>C?Math.max(0,Math.min(1,(A-C)/Math.max(1e-6,L-C))):0;this.light&&_>2&&this.light.drawSpots(E,w,v,I,{vis0:C,vis1:L,gain:Me.line.gain*g,limit:U,maxHalf:Math.max(2,(L-C)*_*.45)}),window.__lineDebug&&(this._dbg=this._dbg||{lines:[],marks:[]},this._dbg.lines[M]=v.map(it=>({u:+it.u.toFixed(3),a:+it.alpha.toFixed(3),size:+it.size.toFixed(3)})),this._dbg.t=s,this._dbg.spawns=this.spots.spawnCount,this._dbg.groups=this.spots.groups.size,window.__lineSpots=this._dbg);let O=[],B=[],$=[],z=[],V=[],Z=lf(x.hits,s,Me.hover.tau),ct=()=>{z.length>1&&$.push("M"+z.concat(V.reverse()).join("L")+"Z"),z=[],V=[]};for(let it=0;it<x.count;it++){let gt=x.screen[it],ot=0,Lt=0;for(let Ut of x.hits){let me=s-Ut.time,ae=Math.abs(gt.s-Ut.s)-me*3.8,Re=Math.exp(-1.65*me-ae*ae/.48);ot+=.01*Ut.power*Re*Math.cos(ae*6),Lt=Math.max(Lt,Re*Math.min(1,Ut.power*.22))}ot*=x.samples[it].mobility;let re=0,bt=0;if(x.side==="right"){let Ut=x.screen[Math.max(0,it-1)],me=x.screen[Math.min(it+1,x.screen.length-1)],ae=me.x-Ut.x,Re=me.y-Ut.y,de=u/(gt.z*(Math.hypot(ae,Re)||1));re=-Re*de,bt=ae*de}let jt=Ut=>{let me=x.side==="right"?ot:ot+Ut,ae=gt.z+me*f.fwd[1],Re=gt.x+me*(u*f.right[1]-(gt.x-e*.5)*f.fwd[1])/ae+re*Ut,de=gt.y-me*(u*f.up[1]+(gt.y-n*.5)*f.fwd[1])/ae+bt*Ut;return Re.toFixed(1)+" "+de.toFixed(1)},Qt=x.width*.5;O.push(jt(Qt)),B.push(jt(-Qt)),Lt>.045?(z.push(jt(Qt*Lt*1.6)),V.push(jt(-Qt*Lt*1.6))):z.length&&ct()}ct(),x.glint.setAttribute("d",$.join("")),x.path.setAttribute("d","M"+O.concat(B.reverse()).join("L")+"Z");let Tt=Math.min(1,Z),Y=Me.line.base+Me.hover.basePulse*Math.sin(s*.9+M);x.path.style.opacity=(x.alpha*(Y+(1-Y)*Tt)).toFixed(3);let Q=x.screen[Math.floor(x.screen.length/2)];Q&&(x.depthPrev=Math.min(1,Math.max(0,(Q.z-3)/24)))}),this.marks.forEach((x,M)=>{if(x.screen=x.samples.map(y),x.fadeGrad){let A=x.fadeS||.2,U=x.screen[0],O=null;for(let B=0;B<x.samples.length;B++)if(x.samples[B].s>=A){O=x.screen[B];break}if(U&&O){let B=x.fadeGrad;B.setAttribute("x1",U.x.toFixed(1)),B.setAttribute("y1",U.y.toFixed(1)),B.setAttribute("x2",O.x.toFixed(1)),B.setAttribute("y2",O.y.toFixed(1))}}if(ng(x,y,u,o,s),!this.light)return;let v=x.length>1,E=this.spots.update("mark"+M,{count:v?Me.mark.longCount:Me.mark.shortCount,speed:Me.mark.speed,size:v?Me.mark.longSize:Me.mark.shortSize,life:Me.mark.life,wander:Me.mark.wander,spawn:Me.mark.spawn},s,p),w=Dn((o-x.delay)/x.duration),_=x.screen.map(A=>({x:A.x,y:A.y})),b=rh(_),P=b[b.length-1]||1,C=x.screen[x.screen.length>>1],L=u*x.width/(2*Math.max(.5,C?C.z:8)),D=x.fadeS||0,I=A=>{if(!D)return 1;let U=A*P,O=Math.min(1,Math.max(0,U/D)),B=Math.min(1,Math.max(0,(P-U)/D));return O*O*(3-2*O)*B*B*(3-2*B)};if(P>2&&this.light.drawSpots(_,b,E,L,{vis0:0,vis1:1,gain:Me.mark.gain*g,thickness:Me.mark.thickness,limit:w,maxHalf:Math.max(2,P*.45*(.15+.85*w)),spotFade:I}),window.__lineDebug&&this._dbg&&x.part==="portal"&&x.fadeGrad&&x.screen[0]&&(this._dbg.fade=this._dbg.fade||[I(0),I(.5),I(1)],this._dbg.fadeMask=!!x.fadeMask,this._dbg.fadeBottomY=Math.round(x.screen[0].y)),window.__lineDebug&&this._dbg){this._dbg.marks[M]=E.length,this._dbg.marksMid=this._dbg.marksMid||[],this._dbg.posts=this._dbg.posts||[];let A=x.screen[x.screen.length>>1];if(A&&(this._dbg.marksMid[M]={x:Math.round(A.x),y:Math.round(A.y)}),x.part==="portal"){let U=x.screen[2],O=x.screen[x.screen.length-3];U&&O&&this._dbg.posts.push({x:Math.round(U.x),y:Math.round(U.y),x2:Math.round(O.x),y2:Math.round(O.y),h:Math.round(x.screen[x.screen.length>>1].y)})}}}),this.light&&this.light.end(),r%6===0)for(let x of this.marks)x.path.style.opacity=(x.alpha*.14).toFixed(3)}};var Ca=class{constructor(t){this.el=t,this.lines=[]}set(t){this.lines=t,this.el.textContent=t.join(`
`)}};var Qi={friend1:"\u665A\u4E0A\u5403\u591C\u5BB5\u6765\u4E0D\u6765\uFF1F",friend2:"\u600E\u4E48\u90A3\u4E48\u4E45\u6CA1\u53CD\u5E94\uFF1F",friend3:"\u884C\uFF0C\u8001\u5730\u65B9\u7B49\u4F60",replyPlaceholder:"\u76F4\u63A5\u6253\u5B57\u56DE\u590D\u2026",hint:"\u56DE\u8F66\u53D1\u9001",tap:"\u70B9\u51FB\u653E\u4E0B\u624B\u673A"},fn=(i,t,e=1)=>[i[0]+t[0]*e,i[1]+t[1]*e,i[2]+t[2]*e];function hf(i){let t=i.center(),{x:e,y:n,n:s}=i.axes();return{bubble1:fn(fn(fn(t,e,.07),n,.108),s,.03),bubble2:fn(fn(fn(t,e,.086),n,.042),s,.065),bubble3:fn(fn(fn(t,e,.078),n,-.024),s,.035),mine:fn(fn(fn(t,e,-.066),n,-.026),s,.045),reply:fn(fn(fn(t,e,.108),n,-.038),s,.03),orbFrom:[t[0]-1.6,t[1]+.15,t[2]+.9],orbCtrl:[t[0]-1.2,t[1]+1.15,t[2]-5.8],orbTo:[t[0]+7.5,t[1]+.66,t[2]-6.5]}}function uf(i,t,e,n){let s=1-n;return[s*s*i[0]+2*s*n*t[0]+n*n*e[0],s*s*i[1]+2*s*n*t[1]+n*n*e[1],s*s*i[2]+2*s*n*t[2]+n*n*e[2]]}var Ie=i=>document.getElementById(i),na=Ie("c"),rb=Ie("pick"),ob=Ie("err"),ab=Ie("ui"),q={phase:"idle",t:0,started:!1,paused:!1,ended:!1,auto:hn.autoplay,typingAt:1/0,tapAt:1/0,clickT:null,sentText:null,events:[],orb:null,orbHidden:!1,ready:!1,assetBytes:0,frames:0,fps:0,size:[0,0],css:[1280,720],dpr:1},zt={pitch:ve.entryPitch,focus:Ce.focusEntry,dofStrength:Ce.dofStrength,maxCoc:Ce.dofMaxCoc,exposure:Sn.exposure,bright:1,screenOp:1,bubbleOp:1,parYaw:0,parPitch:0,phoneDrop:0,phoneDissolve:0},Ti=new fa,fe,pd,Al,ps,Rl,oa,Pl,pe,St,qi,qr,Vs,gd,Vt=null,ie,xd,Lm=!1,Il=!1,ia=0,_d=0;var he={dur:.46,shrink:.12,camStart:.12,camEnd:.4,appDelay:.18,appEnd:.46,settleFrom:.3,curScale:.94,appScale:.94,travel:1.06,curFadeFrom:.32,curFade:.75},sa={dur:ei.kb/1e3,ease:ei.ease,liftM:.009},cb=(i,t,e,n)=>{let s=3*i,r=3*(e-i)-s,o=1-s-r,a=3*t,c=3*(n-t)-a,l=1-a-c,h=f=>((o*f+r)*f+s)*f,d=f=>((l*f+c)*f+a)*f,u=f=>(3*o*f+2*r)*f+s;return f=>{if(f<=0)return 0;if(f>=1)return 1;let m=f;for(let g=0;g<8;g++){let x=h(m)-f;if(Math.abs(x)<1e-5)return d(m);let M=u(m);if(Math.abs(M)<1e-6)break;m-=x/M}let y=0,p=1;m=f;for(let g=0;g<24;g++){let x=h(m);if(Math.abs(x-f)<1e-5)break;x<f?y=m:p=m,m=(y+p)/2}return d(m)}},lb=(()=>{let i=/cubic-bezier\(([^)]+)\)/.exec(sa.ease||"");if(!i)return je.outCubic;let t=i[1].split(",").map(Number);return t.length!==4||t.some(e=>!Number.isFinite(e))?je.outCubic:cb(t[0],t[1],t[2],t[3])})(),$t={breathOn:!1,kbOn:!1,kbT0:-1,kbFrom:0,kbLift:0,kick:0,appActive:!1,appT0:-1},ue=null;function Cl(i=!1){let t=Math.max(2,document.documentElement.clientWidth||window.innerWidth||1280),e=Math.max(2,document.documentElement.clientHeight||window.innerHeight||720),n=Math.min(window.devicePixelRatio||1,Ce.dprMax)*Ce.scale,s=Math.max(2,Math.floor(t*n)),r=Math.max(2,Math.floor(e*n));!i&&s===q.size[0]&&r===q.size[1]||(q.size=[s,r],q.css=[t,e],q.dpr=n,na.width=s,na.height=r,na.style.width=t+"px",na.style.height=e+"px",ps&&ps.resize(s,r),oa&&oa.resize(s,r),ie&&(ie.fov=ve.fov))}function Dm(){if(!St||!St.el)return null;let i=St.el;if(i.__winLayers)return ue=i.__winLayers,ue;let t=c=>c.map(l=>i.querySelector(l)).filter(Boolean),e=document.createElement("div");e.className="win-desktop",e.style.cssText="position:absolute;inset:0;z-index:0;overflow:hidden;background:radial-gradient(120% 92% at 50% 18%,#34353d 0%,#1e1f24 56%,#0d0e12 100%);";let n=document.createElement("img");n.className="win-wallpaper",n.alt="",n.style.cssText="position:absolute;inset:-9%;width:118%;height:118%;object-fit:cover;filter:blur(16px) brightness(.56) saturate(.86);opacity:.95;",n.src=St.img&&St.img.src||"./media/photo-placeholder.jpg",e.appendChild(n);let s=document.createElement("div");s.className="win-cam",s.style.cssText="position:absolute;inset:0;z-index:2;overflow:hidden;background:#141415;border-radius:inherit;transform-origin:50% 50%;will-change:transform,opacity;box-shadow:0 0 0 1px rgba(255,255,255,.06), 0 14px 30px rgba(0,0,0,.5);";let r=document.createElement("div");r.className="win-app",r.style.cssText="position:absolute;inset:0;z-index:3;overflow:hidden;background:var(--qq-bg,#0f0f11);transform-origin:50% 50%;will-change:transform,opacity;display:none;",i.insertBefore(r,i.firstChild),i.insertBefore(s,r),i.insertBefore(e,s);for(let c of t([".photo-main",".photo-glow",".photo-vignette",".photo-grain",".screen-caption"]))s.appendChild(c);for(let c of t([".screen-head",".screen-chat",".screen-composer",".screen-ime"]))r.appendChild(c);let o=i.querySelector(".screen-bar");o&&(o.style.zIndex="6");let a=i.querySelector(".screen-glare");return a&&(a.style.zIndex="5"),ue={desktop:e,cam:s,app:r,wallpaper:n,el:i},i.__winLayers=ue,ue}function Nm(i){if(!ue)return;let t=St?St.cssW:412,{cam:e,app:n}=ue,s=ti(i/he.dur),r=1-(1-he.curScale)*je.outCubic(ti(i/he.shrink)),o=0;if(i>he.camStart){let h=ti((i-he.camStart)/(he.camEnd-he.camStart));o=-he.travel*t*je.inOutCubic(h),r-=.04*je.inCubic(h)}let a=1-he.curFade*ti((i-he.curFadeFrom)/.14),c=he.travel*t,l=he.appScale;if(i>=he.appDelay){let h=ti((i-he.appDelay)/(he.appEnd-he.appDelay));c=he.travel*t*(1-je.outCubic(h));let d=ti((i-he.settleFrom)/(he.dur-he.settleFrom));l=he.appScale+(1-he.appScale)*je.outCubic(d)}$t.kick=Math.sin(Math.PI*s),e.style.display="",e.style.transform=`translate3d(${o.toFixed(3)}px,0,0) scale(${r.toFixed(5)})`,e.style.opacity=String(Math.max(0,Math.min(1,a))),i>=he.appDelay?(n.style.display="",n.style.transform=`translate3d(${c.toFixed(3)}px,0,0) scale(${l.toFixed(5)})`,n.style.opacity="1"):n.style.display="none"}function hb(){if($t.kick=0,$t.appActive=!1,$t.appT0=-1,!ue)return;let{cam:i,app:t}=ue;i.style.display="",i.style.transform="",i.style.opacity="",t.style.display="none",t.style.transform="",t.style.opacity="",ue.el.classList.remove("chat-on")}function ub(i){if(St){if(Dm(),$t.appActive=!0,$t.appT0=i,ue){let t=St.img&&St.img.src;t&&ue.wallpaper&&(ue.wallpaper.src=t)}St.el.classList.add("chat-on"),Nm(0)}}function db(i){if(!$t.appActive)return;let t=i-$t.appT0;Nm(t),t>=he.dur-1e-6&&($t.appActive=!1,$t.kick=0,ue&&(ue.cam.style.display="none",ue.cam.style.transform="",ue.cam.style.opacity="",ue.app.style.display="",ue.app.style.transform="",ue.app.style.opacity=""))}var fb=new Set(["entering","notice","messages","typing","sent","tap"]);function pb(){let i=q.started&&!q.ended&&fb.has(q.phase);$t.breathOn=i;let t=$t.kbOn?1:0,e=$t.kbT0>=0?ti((q.t-$t.kbT0)/sa.dur):1;$t.kbLift=ti($t.kbFrom+(t-$t.kbFrom)*lb(e)),Vt&&(Vt.kbLift=$t.kbLift,Vt.breathOn=i,Vt.kick=$t.kick)}function yd(i){if(!St)return;St.showKeyboard(i);let t=!!i;t!==$t.kbOn&&($t.kbFrom=$t.kbLift,$t.kbOn=t,$t.kbT0=q.t)}function mb(){$t.kbOn=!1,$t.kbT0=-1,$t.kbFrom=0,$t.kbLift=0,$t.kick=0,$t.breathOn=!1,Vt&&(Vt.kbLift=0,Vt.kick=0,Vt.breathOn=!1),hb()}function bn(i,t,e){q.events.push({when:i,fn:t,done:!1,skippable:!!(e&&e.skippable)})}function Fm(){if(q.phase!=="messages"&&q.phase!=="sent")return!1;let i=null;for(let t of q.events)t.done||!t.skippable||t.when<=q.t||(!i||t.when<i.when)&&(i=t);if(!i)return!1;i.done=!0;try{i.fn()}catch(t){console.error("[act3] skip",t)}return!0}function gb(){for(let i of q.events)if(!i.done&&q.t>=i.when){i.done=!0;try{i.fn()}catch(t){console.error("[act3] event",t)}}q.events.length>64&&(q.events=q.events.filter(i=>!i.done))}function Um(){ie.pos=Dl,ie.yaw=Vm+zt.parYaw,ie.pitch=zt.pitch+zt.parPitch,ie.fov=ve.fov}function ra(){q.started||(q.started=!0,q.paused=!1,q.phase="entering",q.t=0,q.events.length=0,zt.pitch=ve.entryPitch,zt.focus=Ce.focusEntry,zt.dofStrength=Ce.dofStrength,zt.maxCoc=Ce.dofMaxCoc*1.15,zt.exposure=Sn.exposure*.985,zt.bright=.62,zt.screenOp=1,zt.bubbleOp=1,zt.parYaw=0,zt.parPitch=0,zt.phoneDrop=0,zt.phoneDissolve=0,pe.drop=0,pe.dissolve=0,pe.visible=!0,mb(),Ti.clear(),Ti.add(zt,"bright",1,.5,je.outCubic),nn(sn.ENTER,{}),bn(.85,()=>document.body.classList.remove("white-hold")),bn(.85+Ye.enter,()=>{q.phase="notice",St.notice.hidden=!1,pe.shake=.65,nn(sn.BUZZ,{}),q.auto&&bn(q.t+.45,Om)}),Il||Nl())}function Om(){q.phase==="notice"&&(St.notice.hidden=!0,ub(q.t),xb(),bn(q.t+Ye.msg2-Ye.enter,_b,{skippable:!0}),bn(q.t+Ye.input-Ye.enter,yb))}function xb(){q.phase="messages",St&&St.chatShow(Wm,!0),nn(sn.BUBBLE,{index:1})}function _b(){St&&St.chatShow(Xm,!0),pe.shake=1,nn(sn.BUZZ,{}),nn(sn.BUBBLE,{index:2})}function yb(){q.phase="typing",q.typingAt=q.t,qr.show(),yd(!0),St&&St.setKeyboardText("")}function vd(i){if(q.phase!=="typing"||q.sentText!==null||!i.trim())return;q.sentText=i,q.phase="sent",qr.hide(),yd(!1);let t=St?St.chatAddPhoto(St.chatPhotoUrl):null,e=St?St.chatAdd({text:i,mine:!0}):qi.add({text:i,world:aa.mine,mine:!0,bob:.6});bn(q.t+.1,()=>{St&&St.chatShow(t,!0)}),bn(q.t+.18,()=>{St?St.chatShow(e,!0):qi.show(e),nn(sn.SEND,{text:i})}),bn(q.t+.3,()=>{St&&(Gs=St.chatAdd({typing:!0}),St.chatShow(Gs,!0))}),bn(q.t+Ye.replyDelay,vb,{skippable:!0}),bn(q.t+Ye.tapDelay,Mb,{skippable:!0})}function vb(){!Gs&&St&&(Gs=St.chatAdd({typing:!0}),St.chatShow(Gs,!0)),St?St.chatSetText(Gs,Qi.friend3):qi.setText(Gs,Qi.friend3),pe.shake=.85,nn(sn.BUZZ,{}),nn(sn.BUBBLE,{index:3})}function Mb(){q.phase="tap",q.tapAt=q.t,Ie("tapHint").classList.add("on")}function Md(){q.phase==="tap"&&(q.phase="raise",q.clickT=q.t,yd(!1),Ie("tapHint").classList.remove("on"),nn(sn.PHONE_DOWN,{}),q.events=q.events.filter(i=>!i.done),Ti.add(zt,"pitch",ve.pitch,Ye.raiseDur,je.inOutCubic),Ti.add(zt,"focus",Ce.focusStreet,Ye.raiseDur*1.1,je.inOutCubic),zt.dofStrength=Ce.dofStrength,zt.maxCoc=Ce.dofMaxCoc,Ti.add(zt,"exposure",Sn.exposure*1.045,Ye.raiseDur,je.outCubic),Ti.add(zt,"bubbleOp",0,.9,je.outCubic),Ti.add(zt,"screenOp",0,.42,je.inCubic),Ti.add(zt,"bright",.18,.35,je.inCubic),Ti.add(pe,"drop",1,.95,je.inOutCubic),bn(q.t+1.05,()=>{pe.visible=!1}),bn(q.t+.6,()=>{St?St.chatHideAll():qi&&qi.hideAll()}),bn(q.t+Ye.orbDelay,bb),bn(q.t+Ye.titleDelay,wb),bn(q.t+Ye.orbDelay+Ye.orbDur,Tb))}function bb(){q.orb={t0:q.t,...aa},nn(sn.ORB,{})}function Sb(){if(!q.orb||q.orbHidden)return;let i=ti((q.t-q.orb.t0)/Ye.orbDur),t=je.inOutSine(i),e=uf(q.orb.orbFrom,q.orb.orbCtrl,q.orb.orbTo,t),n=ie.project(e,q.css[0],q.css[1]),s=Ie("echo");s.hidden=n.behind||n.x<-130||n.x>q.css[0]+130,s.hidden||(s.style.transform="translate("+n.x+"px,"+n.y+"px) scale("+$r(3.6/n.z,.68,1.45)+")",s.style.opacity=String(.86+.1*Math.sin(q.t*18)+.04*Math.sin(q.t*31)))}function Tb(){q.orbHidden||(q.orbHidden=!0,Ie("echo").hidden=!0)}function wb(){q.phase!=="title"&&(q.phase="title",Vs.show(q.t,q.sentText,Qi.friend3))}async function bd(i){if(xd=i,!St)return!1;let t=await St.setPhoto(i);return t&&Vs.setPhoto(i),t&&ue&&ue.wallpaper&&(ue.wallpaper.src=i),t}function Sd(i){if(q.paused)return;let t=i*Ye.speed;q.t+=t,Ti.update(t),gb(),Eb(t),db(q.t),pb(),pe.visible!==!1&&pe.update(t,ie,q.css,q.t),Sb(),q.auto&&(q.phase==="typing"&&q.sentText===null&&q.t>q.typingAt+1?vd("\u597D"):q.phase==="tap"&&q.t>q.tapAt+1&&Md()),Ab()}function Eb(i){if(q.started){let r=(Ll.x/Math.max(1,q.css[0])-.5)*2,o=(Ll.y/Math.max(1,q.css[1])-.5)*2;zt.parYaw=Jr(zt.parYaw,$r(r,-1,1)*ve.parallaxYaw,3.2,i),zt.parPitch=Jr(zt.parPitch,$r(-o,-1,1)*ve.parallaxPitch,3,i)}else zt.parYaw=Jr(zt.parYaw,0,5,i),zt.parPitch=Jr(zt.parPitch,0,5,i);let t=["entering","messages","typing","sent","tap"].includes(q.phase),e=t?Math.sin(q.t*.43)*.1:0,n=t?Math.sin(q.t*.61+1.2)*.14:0;Um(),ie.eyeTransition(In.pos[1],ve.eyeH,q.t);let s=q.phase==="title"?Math.sin(q.t*.45)*.009:0;ie.pos=[Dl[0]-zt.parYaw*.024+s,ie.pos[1],Dl[2]],ie.yaw+=e,ie.pitch+=n}function Bm(){if(!St)return;let[i,t]=q.css;Vt&&Vt.loaded?St.updateFromWorldCorners(ie,i,t,Vt.screenCorners()):St.update(ie,i,t,pe.model)}function Ab(){let[i,t]=q.css;if(St&&q.phase==="typing"&&St.setKeyboardText(Ie("reply").value),St){let e=pe.dissolve||0,n=Math.max(0,1-e*12);!Ce.phoneOn||!Ce.screenOn||zt.screenOp*n<=.01||e>.08?St.hide():(St.brightness=Math.min(1.18,zt.bright*1.1),St.opacity=zt.screenOp,Bm(),St.setBodyOpacity&&St.setBodyOpacity(Math.max(0,1-pe.dissolve*5.5)))}qi&&qi.update(i,t,q.t,zt.bubbleOp),q.phase==="title"&&Vs.update(ie,i,t,q.t),Vs&&Vs.frostShapes?Vs.frostShapes(ps.frost):ps.frost.clear()}function Xi(){if(!fe)return;let[i,t]=q.size,e=q.t;if(fe.clearColor(0,0,0,1),fe.bindFramebuffer(fe.FRAMEBUFFER,null),fe.viewport(0,0,i,t),i<4||t<4)return;let n=null,s=Ce.postOn;ps.beginScene([0,0,0,1]),fe.disable(fe.BLEND),fe.enable(fe.DEPTH_TEST),fe.depthMask(!1),fe.disable(fe.CULL_FACE),hn.flatBg||Rl.draw({camera:ie,W:i,H:t,time:e}),fe.depthMask(!0),fe.enable(fe.DEPTH_TEST),fe.depthFunc(fe.LESS);let r=Gm(),o={camera:ie,W:i,H:t,time:e,dpr:q.dpr,sizeMul:1.12,fogOn:Sn.fogOn,look:Sn,drift:1,wind:1.5,pokes:r};Ce.sceneOn&&Pl.draw(o),!Vt&&Ce.phoneOn&&pe.visible!==!1&&pe.draw({...o,pokes:null}),s&&Sn.raysOn&&oa&&(n=oa.render(ie,i,t,ps.rt.depthTex,Sn.rayAmount)),Ws(fe),fe.viewport(0,0,i,t),fe.disable(fe.BLEND);let a=s?{...Ce}:{...Ce,dofOn:!1,bloomOn:!1},c=s?{...Sn,exposure:zt.exposure}:{exposure:1,lift:0,contrast:1,saturation:1,curve:0,grain:0,vignette:0,shoulder:0,warmWhite:[1,1,1],warmTint:[0,0,0]};if(ps.render(ie,c,a,e,{focus:zt.focus,dofStrength:zt.dofStrength,maxCoc:zt.maxCoc,raysTex:n,raysAmount:n?1:0}),Vt)if(Ce.phoneOn&&pe.visible!==!1){let l=Math.abs(zt.focus-Vt.dist);Vt.setLook({bright:Math.max(zt.bright,.55),saturate:s?Sn.saturation:1,blur:l*2.6+Vt.drop*3.4,opacity:1-Vt.drop*.55}),Vt.render(s?zt.exposure:1)}else Vt.hideCanvas()}function km(i){ia=requestAnimationFrame(km);let t=Math.min(.05,Math.max(1e-4,(i-_d)/1e3));_d=i,Sd(t),Xi(),q.frames++,q.frames%20===0&&zm()}function Nl(){Il||(Il=!0,_d=performance.now(),ia=requestAnimationFrame(km))}function Td(){Il=!1,ia&&cancelAnimationFrame(ia),ia=0}function Rb(){q.paused=!0,Td()}function Cb(){q.paused=!1,q.started&&Nl()}function zm(){if(!gd||!hn.hud)return;let i={phase:q.phase,t:q.t.toFixed(2),focus:zt.focus.toFixed(2),dof:zt.dofStrength.toFixed(2),pitch:ie.pitch.toFixed(1)};gd.set([`act3  ${i.phase}  t=${i.t}s`,`pitch ${i.pitch}\xB0  focus ${i.focus}m  dof ${i.dof}`,`canvas ${q.size[0]}\xD7${q.size[1]}  dpr ${q.dpr.toFixed(2)}`,`points ${Pl?Pl.count.toLocaleString():"-"}`,`orb ${q.orb?"fly":"-"}  bubbles ${qi?qi.items.length:0}`])}var Ll={x:1280/2,y:720/2},Fl=6,Xr=[],ea=new Float32Array(Fl*4),Im=new Float32Array(Fl),md=new Float32Array(Fl*2),Wr={x:-1e9,y:-1e9,t:-1e9,dx:0,dy:0};function Hm(i,t,e=1,n=!1){if(q.phase!=="title")return 0;let s=q.t,r=i-Wr.x,o=t-Wr.y,a=Math.hypot(r,o);if(!n&&a<6)return 0;let c=Math.max(1/240,s-Wr.t),l=a/c,h=Wr.dx,d=Wr.dy;a>.5&&(h=r/a,d=o/a),!h&&!d&&(h=1,d=0);let u=Math.max(0,Math.min(1,e*(.1+l/2600)));if(u<.03)return 0;for(Xr.push({x:i,y:t,t:s,amp:u,r:54,dx:h,dy:d});Xr.length>Fl;)Xr.shift();return Wr={x:i,y:t,t:s,dx:h,dy:d},Xr.length}function Gm(){let i=0,t=(q.size[0]||1)/Math.max(1,q.css[0]);for(let e of Xr){let n=q.t-e.t;if(n<-.01||n>2.4)continue;let s=i++;ea[s*4]=e.x*t,ea[s*4+1]=e.y*t,ea[s*4+2]=e.r*t,ea[s*4+3]=Math.max(0,n),Im[s]=e.amp,md[s*2]=e.dx,md[s*2+1]=e.dy}return{n:i,xyra:ea,amp:Im,dir:md}}window.addEventListener("mousemove",i=>{Ll.x=i.clientX,Ll.y=i.clientY,Hm(i.clientX,i.clientY)});window.addEventListener("pointerdown",i=>{Fm()||(q.phase==="tap"?Md():q.phase==="typing"&&i.target!==Ie("reply")&&qr.focus())},!0);var Dl=[0,0,0],Vm=0,aa=null,Wm,Xm,Gs;async function Pb(){let{gl:i,caps:t}=Bd(na);fe=i,pd=t,Al=kd(fe),ps=new _a(fe,Al,pd),Rl=new ga(fe,Al),Rl.sunDir=Jl,Rl.setPalette(Sn.grade==="day"?"day":Sn.grade==="dusk"?"dusk":Sn.grade==="paledusk"?"paledusk":"pale"),ie=new Xs;let e=Kr(In.yaw);Dl=[In.pos[0]+e[0]*ve.forward-e[2]*ve.sidewalk,In.pos[1]+ve.eyeH,In.pos[2]+e[2]*ve.forward+e[0]*ve.sidewalk],Vm=In.yaw+ve.yawOffset,Um(),Cl(!0),Xd(Ib),qd();let n=await ef(Wd);Ie("pickText").textContent="\u70B9\u4E91\u5C31\u7EEA \xB7 \u6B63\u5728\u51C6\u5907\u8857\u666F",Ie("pickPct").textContent="",await new Promise(a=>setTimeout(a,0)),oa=new ba(fe,Al,pd,n);let s=Yd(n);Pl=new Ys(fe,{buffer:s.buffer,count:s.count}),q.assetBytes=n.byteLength;let r={w:Ee.w,h:Ee.h};if(Ce.phoneOn)try{let a=await Promise.resolve().then(()=>(Pm(),Cm));Vt=new a.Phone3D(Ie("phone"),{camera:ie,dist:Vn.dist,low:Vn.low,tilt:.32}),await Vt.load("./assets/k100.glb"),r={w:a.SCREEN_M.w,h:a.SCREEN_M.h}}catch(a){console.warn("[act3] \u771F\u6A21\u578B\u4E0D\u53EF\u7528\uFF0C\u56DE\u9000\u70B9\u4E91\u673A\u8EAB\uFF1A",a&&(a.message||a)),Vt=null}if(pe=Vt||new va(fe,ie,{dist:Vn.dist,low:Vn.low,tilt:Vn.tilt,style:Vn.style,dim:Vn.dim,density:Vn.density,rimSize:Vn.rimSize,rimGain:Vn.rimGain}),St=new ya(ab,Vt?{w:r.w,h:r.h,cssW:412,body:!1}:{w:r.w,h:r.h}),St.setGrade(Gd.grade),Vt&&Vt.displayInfo){let a=Vt.displayInfo();a&&a.rCss&&St.setDisplayRadius(a.rCss)}St.notice=St.el.querySelector(".notice"),St.notice.onclick=Om,Vs=new Ra(Ie("coda")),xd?bd(xd):St.setPhoto("./media/photo-placeholder.jpg"),St.setCaption("\u521A\u521A \xB7 \u591C\u5E02"),Dm(),St.onKey=a=>{if(q.phase!=="typing"||q.sentText!==null)return;let c=Ie("reply");if(a==="send"){qr.commit();return}a==="backspace"?c.value=c.value.slice(0,-1):c.value+=a==="space"?" ":a,c.dispatchEvent(new Event("input",{bubbles:!0})),St.setKeyboardText(c.value)},window.addEventListener("keydown",a=>{!St||q.phase!=="typing"||(a.key.length===1?St.flashKey(a.key):a.key==="Backspace"?St.flashKey("backspace"):a.key==="Enter"&&St.flashKey("send"))}),Bm(),aa=hf(pe),Wm=St.chatAdd({text:Qi.friend1}),Xm=St.chatAdd({text:Qi.friend2}),qr=new Sa({el:Ie("replybar"),input:Ie("reply"),hintEl:Ie("replyHint"),camera:ie,onSend:vd}),qr.setAnchor(aa.reply),Ie("replyHint").textContent=Qi.hint,Ie("reply").placeholder=Qi.replyPlaceholder,gd=new Ca(Ie("hud")),document.body.classList.toggle("hud",hn.hud),Cl(!0);try{Sd(0)}catch(a){console.error(a)}Xi(),rb.style.display="none",q.ready=!0,Vd(q.assetBytes),zm();let o=kl();if(hn.bench)q.auto=!0,ra(),ca(9.5),Nl();else if(hn.shot||Number.isFinite(hn.t)){q.auto=!0,ra();let a=hn.shot?qm[hn.shot]??1:hn.t;ca(a),Td(),Xi()}else Lm||!o&&!hn.preloadParam||hn.autoplay?setTimeout(()=>ra(),120):Xi();window.addEventListener("resize",()=>Cl())}function ca(i){let t=0;for(;q.t<i&&t++<7200;)Sd(1/60);Xi()}function Ib(i,t){switch(i){case"preload":break;case"activate":if(!q.ready){Lm=!0,Hl(!1);break}Cl(!0),Xi(),Hl(!1),q.started?(q.paused=!1,Nl()):ra();break;case"pause":Rb();break;case"resume":Cb();break;case"seated":break;case"photo":if(t){let e=t.dataURL||t.url||t.blobUrl||t.src;e&&bd(e)}break;case"mute":break;case"seek":Number.isFinite(t&&t.t)&&ca(t.t);break;default:break}}var qm={enter:1.1,msg1:1.95,msg2:3.85,typing:4.7,sent:5.8,reply:7.1,tap:7.5,raise:9,title:15.5,end:24};window.__act3={get state(){return q},get camera(){return ie},get anchors(){return aa},get params(){return{CAM:ve,LOOK:Sn,GFX:Ce,TIME:Ye}},get phone(){return pe},get phone3d(){return Vt},skip:()=>Fm(),advanceTo:ca,render:Xi,snapshot(){return Xi(),document.querySelector("#c").toDataURL("image/png")},sendText:i=>vd(i),click:()=>Md(),poke:(i,t,e=1)=>Hm(i,t,e,!0),pokeData:Gm,get pokeCount(){return Xr.length},setPhoto:bd,jump(i){q.auto=!0,ra(),ca(qm[i]??1),Td(),Xi()},phoneExtent(){if(Vt&&Vt.loaded)return Vt.extent(ie,q.css[0],q.css[1]);let i=new Float32Array(pe.raw),t=q.css[0],e=q.css[1],n=1e9,s=-1e9,r=1e9,o=-1e9;for(let c=0;c<i.length;c+=4){let l=pe.model,h=i[c],d=i[c+1],u=i[c+2],f=l[0]*h+l[4]*d+l[8]*u+l[12],m=l[1]*h+l[5]*d+l[9]*u+l[13],y=l[2]*h+l[6]*d+l[10]*u+l[14],p=ie.project([f,m,y],t,e);p.behind||(p.x<n&&(n=p.x),p.x>s&&(s=p.x),p.y<r&&(r=p.y),p.y>o&&(o=p.y))}let a=[[-1,1,0],[1,1,0],[1,-1,0],[-1,-1,0]].map(([c,l])=>{let h=pe.model,d=c*Ee.w/2,u=l*Ee.h/2,f=6e-4;return ie.project([h[0]*d+h[4]*u+h[8]*f+h[12],h[1]*d+h[5]*u+h[9]*f+h[13],h[2]*d+h[6]*u+h[10]*f+h[14]],t,e)});return{count:pe.rawCount,minx:n,maxx:s,miny:r,maxy:o,screenCorners:a.map(c=>[Math.round(c.x),Math.round(c.y)])}},phoneOutliers(i=8){if(Vt&&Vt.loaded)return{hits:0,sample:[],note:"glb \u673A\u8EAB\u65E0\u70B9\u4E91\u6563\u70B9"};let t=new Float32Array(pe.raw),e=new Uint8Array(pe.raw),n=q.css[0],s=q.css[1],r=pe.model,o=[];for(let a=0,c=0;a<t.length;a+=4,c++){let l=t[a],h=t[a+1],d=t[a+2],u=ie.project([r[0]*l+r[4]*h+r[8]*d+r[12],r[1]*l+r[5]*h+r[9]*d+r[13],r[2]*l+r[6]*h+r[10]*d+r[14]],n,s);if(u.behind)continue;let m=ie.focal(s)*Math.exp(-7.824046+(e[c*16+15]&127)/126*5.703782)/u.z*1.35*1.12*.5;if(u.x-m<500&&(o.push({k:c,local:[l,h,d].map(y=>+y.toFixed(4)),screen:[+u.x.toFixed(1),+u.y.toFixed(1)],code:e[c*16+15],half:+m.toFixed(1)}),o.length>=i))break}return{hits:o.length,sample:o}},phoneStats(){return Vt&&Vt.loaded?Vt.stats():pe.stats(ie,q.size[1],{dpr:q.dpr,sizeMul:pe.style==="shaded"?1:1.12})},displayInfo(){return Vt&&Vt.displayInfo?Vt.displayInfo():null},phoneMotion(){let i=Vt&&Vt.displayInfo?Vt.displayInfo():null;return{breathOn:$t.breathOn,breath:Vt?Vt.stats().breath:{x:0,y:0,rollDeg:0,dxMm:0,dyMm:0},kbOn:$t.kbOn,kbLift:+$t.kbLift.toFixed(4),kbLiftM:+(sa.liftM*$t.kbLift).toFixed(5),kbCurve:{dur:sa.dur,ease:sa.ease},kick:+$t.kick.toFixed(4),appSwitch:{active:$t.appActive,t0:$t.appT0,dur:he.dur,progress:$t.appT0>=0?+ti((q.t-$t.appT0)/he.dur).toFixed(4):0,curScale:he.curScale,appScale:he.appScale,travel:he.travel,state:ue?{cam:ue.cam.style.transform,camOpacity:ue.cam.style.opacity,app:ue.app.style.transform,appDisplay:ue.app.style.display}:null},display:i}},get winLayers(){return ue},messages:()=>Gl(),ready:()=>q.ready};Pb().catch(i=>{console.error(i),ob.textContent="\u542F\u52A8\u5931\u8D25\uFF1A"+(i&&(i.stack||i.message)||i);let t=Ie("pickText");t&&(t.textContent="\u8F7D\u5165\u5931\u8D25")});})();
/*! Bundled license information:

three/build/three.core.js:
three/build/three.module.js:
  (**
   * @license
   * Copyright 2010-2026 Three.js Authors
   * SPDX-License-Identifier: MIT
   *)
*/
