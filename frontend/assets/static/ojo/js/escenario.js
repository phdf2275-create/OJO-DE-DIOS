/* Medidas de la partida que se está viendo y rayo contra los obstáculos. */
let MW=64,MH=34;const HZ=20;
function rayo(R,x,y,dx,dy,mx){let t=mx;const ix=1/(dx||1e-9),iy=1/(dy||1e-9);
 for(let i=0;i<R.length;i++){const r=R[i];let u=(r[0]-x)*ix,v=(r[0]+r[2]-x)*ix,p=(r[1]-y)*iy,q=(r[1]+r[3]-y)*iy,w;if(u>v){w=u;u=v;v=w}if(p>q){w=p;p=q;q=w}const a=u>p?u:p,b=v<q?v:q;if(b>=a&&b>=0){const z=a>0?a:0;if(z<t)t=z}}return t}
