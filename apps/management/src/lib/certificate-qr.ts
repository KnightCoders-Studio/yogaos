/** QR Model 2, version 6-L, byte mode, mask 0. Supports up to 134 UTF-8 bytes. */
export function certificateQr(value:string):boolean[][] {
 const bytes=new TextEncoder().encode(value);if(bytes.length>134)throw new Error('Verification URL is too long for the QR code');
 const bits:number[]=[];const push=(v:number,n:number)=>{for(let i=n-1;i>=0;i--)bits.push((v>>>i)&1);};push(4,4);push(bytes.length,8);for(const b of bytes)push(b,8);push(0,Math.min(4,1088-bits.length));while(bits.length%8)bits.push(0);const data:number[]=[];for(let i=0;i<bits.length;i+=8)data.push(bits.slice(i,i+8).reduce((a,b)=>(a<<1)|b,0));for(let pad=0;data.length<136;pad++)data.push(pad%2?0x11:0xec);
 const mul=(a:number,b:number)=>{let p=0;while(b){if(b&1)p^=a;b>>>=1;a<<=1;if(a&0x100)a^=0x11d;}return p;};
 let generator=[1],root=1;for(let i=0;i<18;i++){const next=Array(generator.length+1).fill(0) as number[];for(let j=0;j<generator.length;j++){next[j]^=generator[j]!;next[j+1]^=mul(generator[j]!,root);}generator=next;root=mul(root,2);}
 const blocks=[data.slice(0,68),data.slice(68)],ecc=blocks.map(block=>{const rem=[...block,...Array(18).fill(0)] as number[];for(let i=0;i<block.length;i++){const factor=rem[i]!;for(let j=0;j<generator.length;j++)rem[i+j]^=mul(generator[j]!,factor);}return rem.slice(-18);});
 const codewords:number[]=[];for(let i=0;i<68;i++)for(const b of blocks)codewords.push(b[i]!);for(let i=0;i<18;i++)for(const b of ecc)codewords.push(b[i]!);
 const n=41;const matrix:(boolean|null)[][]=Array.from({length:n},()=>Array(n).fill(null));const set=(r:number,c:number,v:boolean)=>{if(r>=0&&r<n&&c>=0&&c<n)matrix[r]![c]=v;};
 for(const [r,c] of [[0,0],[0,n-7],[n-7,0]])for(let dy=-1;dy<=7;dy++)for(let dx=-1;dx<=7;dx++){const inside=dy>=0&&dy<7&&dx>=0&&dx<7;set(r!+dy,c!+dx,inside&&(dy===0||dy===6||dx===0||dx===6||(dy>=2&&dy<=4&&dx>=2&&dx<=4)));}
 for(let dy=-2;dy<=2;dy++)for(let dx=-2;dx<=2;dx++)set(34+dy,34+dx,Math.max(Math.abs(dx),Math.abs(dy))!==1);
 for(let i=8;i<n-8;i++){if(matrix[6]![i]===null)set(6,i,i%2===0);if(matrix[i]![6]===null)set(i,6,i%2===0);}
 const fmtData=8;let rem=fmtData<<10;for(let i=14;i>=10;i--)if((rem>>>i)&1)rem^=0x537<<(i-10);const format=((fmtData<<10)|rem)^0x5412;
 for(let i=0;i<15;i++){const bit=((format>>>i)&1)===1;set(i<6?i:i<8?i+1:n-15+i,8,bit);set(8,i<8?n-i-1:i<9?15-i:14-i,bit);}set(n-8,8,true);
 let index=0,up=true;for(let col=n-1;col>0;col-=2){if(col===6)col--;for(let step=0;step<n;step++){const row=up?n-1-step:step;for(let offset=0;offset<2;offset++){const c=col-offset;if(matrix[row]![c]!==null)continue;const byte=codewords[index>>>3]??0;const bit=((byte>>>(7-(index&7)))&1)!==0;set(row,c,bit!==((row+c)%2===0));index++;}}up=!up;}
 return matrix.map(row=>row.map(Boolean));
}
