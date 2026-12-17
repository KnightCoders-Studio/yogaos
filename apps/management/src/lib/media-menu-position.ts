export function mediaMenuPosition(anchor:{left:number;right:number;top:number;bottom:number},viewport:{width:number;height:number},menuHeight:number){
 const margin=8,gap=6;
 const width=Math.max(0,Math.min(256,viewport.width-margin*2));
 const height=Math.max(0,Math.min(menuHeight,viewport.height-margin*2));
 const below=anchor.bottom+gap;
 return {width,maxHeight:Math.max(0,viewport.height-margin*2),left:Math.max(margin,Math.min(anchor.right-width,viewport.width-width-margin)),top:Math.max(margin,Math.min(below+height<=viewport.height-margin?below:anchor.top-gap-height,viewport.height-height-margin))};
}
