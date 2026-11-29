import * as T from './vendor/three/three.mjs';
export const furniturePalette={wood:'#504039',lampWood:'#634e3a',cream:'#dedbd3',cloth:'#d5cfc2',linen:'#ede9e1',metal:'#343434',recess:'#555555',stone:'#e4e1d8',glass:'#cbd3d0',screen:'#101317'};
export const furnitureColors={chair:'#dedbd3',armchair:'#d5cfc2',sofa:'#d5cfc2',bed:'#ede9e1',table:'#343434',coffeeTable:'#343434',cabinet:'#dedbd3',wardrobe:'#dedbd3',shelf:'#dedbd3',tv:'#343434',rug:'#ede9e1',poster:'#b5b5b5',box:'#ffffff',cylinder:'#ffffff',kitchenBody:'#dedbd3',kitchenTop:'#bcb9b1',floorLamp:'#fffcf4',tableLamp:'#fffcf4',chandelier:'#fffcf4',floorLampBase:'#634e3a',tableLampBase:'#634e3a',chandelierMount:'#343434'};
export function restoreFurnitureColors(palette={}){
 const legacy={chair:'furnitureShell',armchair:'upholstery',sofa:'upholstery',bed:'bedding',cabinet:'storage',wardrobe:'storage',shelf:'furnitureWood'};
 return Object.fromEntries(Object.entries(furnitureColors).map(([kind,fallback])=>{
  const color=palette?.[kind]??palette?.[legacy[kind]];
  return [kind,/^#[0-9a-f]{6}$/i.test(color)?color:fallback];
 }));
}
const materials=new Map();
export function furnitureMaterial(kind,role=''){
 const key=`${kind}:${role}`;
 if(materials.has(key))return materials.get(key);
 const material=new T.MeshStandardMaterial({color:furnitureColors[role]||furniturePalette[kind],roughness:kind==='screen'?.22:kind==='cloth'||kind==='linen'?.95:kind==='metal'?.48:.72,metalness:kind==='metal'?.55:0});
 material.userData.furnitureKind=kind;
 if(role)material.userData.roomColor=role;
 materials.set(key,material);return material;
}
export function applyFurnitureColors(model,kind){
 model.traverse(mesh=>{
  if(!mesh.isMesh||mesh.userData.surfaceDetail)return;
  const source=mesh.material,type=source.userData.furnitureKind;
  const lamp=['floorLamp','tableLamp','chandelier'].includes(kind);
  const shade=mesh.name.startsWith('lamp-shade');
  const role=lamp&&!shade?(kind==='chandelier'?'chandelierMount':`${kind}Base`):
    kind==='kitchen'?(['continuous-countertop','continuous-backsplash'].includes(mesh.name)?'kitchenTop':'kitchenBody'):kind;
  if(!Object.hasOwn(furnitureColors,role))return;
  mesh.material=furnitureMaterial(type,role);
  if(source.side!==mesh.material.side){mesh.material=mesh.material.clone();mesh.material.side=source.side;}
 });
 return model;
}
