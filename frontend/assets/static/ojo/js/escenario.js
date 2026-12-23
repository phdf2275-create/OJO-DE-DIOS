/* Planos de los mapas para el Observatorio. El servidor aún no envía posiciones: la escena se dibuja vacía, sin jugadores. */
const MW=64,MH=34,HZ=20;
const COL_SALA={'Estación 07':[[6,5,11,6.5],[47,5,11,6.5],[11,21,9.5,7],[43.500,21,9.5,7],[27.500,7,9,3],[27.500,24,9,3],[22,14,2,6],[40,14,2,6],[4,15,3,3],[57,15,3,3]],
 'Fortaleza del Cañón':[[0,0,64,3],[0,31,64,3],[10,8,3,18],[51,8,3,18],[20,7,8,4],[36,23,8,4],[20,23,8,4],[36,7,8,4],[23,15,2,4],[39,15,2,4]],
 'Metrópolis en Ruinas':[[5,4,8,8],[5,22,8,8],[51,4,8,8],[51,22,8,8],[19,4,8,6],[37,4,8,6],[19,24,8,6],[37,24,8,6],[19,15,3,4],[42,15,3,4]],
 'Mina de Cristal':[[14,5,3,9],[47,20,3,9],[14,20,3,9],[47,5,3,9],[24,9,5,3],[35,22,5,3],[24,22,5,3],[35,9,5,3]]};
function rayo(R,x,y,dx,dy,mx){let t=mx;const ix=1/(dx||1e-9),iy=1/(dy||1e-9);
 for(let i=0;i<R.length;i++){const r=R[i];let u=(r[0]-x)*ix,v=(r[0]+r[2]-x)*ix,p=(r[1]-y)*iy,q=(r[1]+r[3]-y)*iy,w;if(u>v){w=u;u=v;v=w}if(p>q){w=p;p=q;q=w}const a=u>p?u:p,b=v<q?v:q;if(b>=a&&b>=0){const z=a>0?a:0;if(z<t)t=z}}return t}
const escenaVacia=n=>({id:'plano',s:{mapa:n},R:COL_SALA[n],ent:[],bajas:[],suc:[],foco:-1,tk:1,reg:{vida:100,eclipse:false},carga:{x:MW/2,y:MH/2}});
const CUADRO_VACIO={t:0,ent:[],pts:[0,0],ronda:[0,0],armada:false,ct:0};
