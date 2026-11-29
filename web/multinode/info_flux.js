// File sizes checked 14 November 2026; repository links checked 15 November 2026. GB = 10^9 bytes.
const branches=[
  {key:"4B Base",name:"Base",rows:[
    ["BF16",7.75,"https://huggingface.co/black-forest-labs/FLUX.2-klein-base-4B",""],
    ["FP8",4.09,"https://huggingface.co/black-forest-labs/FLUX.2-klein-base-4b-fp8",""],
    ["INT8",4.07,"https://huggingface.co/Botoni/Flux-2-Klein-INT8-ConvRot-Collection","ConvRot"],
    ["NVFP4",2.49,"https://huggingface.co/black-forest-labs/FLUX.2-klein-base-4b-nvfp4",""],
    ["Q8_0",4.42,"https://huggingface.co/unsloth/FLUX.2-klein-base-4B-GGUF",""],
    ["Q6_K",3.39,"https://huggingface.co/unsloth/FLUX.2-klein-base-4B-GGUF",""],
    ["Q5_K_M",3.07,"https://huggingface.co/unsloth/FLUX.2-klein-base-4B-GGUF",""],
    ["Q4_K_M",2.42,"https://huggingface.co/unsloth/FLUX.2-klein-base-4B-GGUF",""],
    ["Q3_K_S",2.1,"https://huggingface.co/unsloth/FLUX.2-klein-base-4B-GGUF",""],
    ["Q2_K",1.45,"https://huggingface.co/unsloth/FLUX.2-klein-base-4B-GGUF",""]
  ]},
  {key:"4B Distilled",name:"Distilled",rows:[
    ["BF16",7.75,"https://huggingface.co/black-forest-labs/FLUX.2-klein-4B",""],
    ["FP8",4.07,"https://huggingface.co/black-forest-labs/FLUX.2-klein-4b-fp8",""],
    ["INT8",4.07,"https://huggingface.co/Botoni/Flux-2-Klein-INT8-ConvRot-Collection","ConvRot"],
    ["NVFP4",2.46,"https://huggingface.co/black-forest-labs/FLUX.2-klein-4b-nvfp4",""],
    ["Q8_0",4.3,"https://huggingface.co/unsloth/FLUX.2-klein-4B-GGUF",""],
    ["Q6_K",3.41,"https://huggingface.co/unsloth/FLUX.2-klein-4B-GGUF",""],
    ["Q5_K_M",3.07,"https://huggingface.co/unsloth/FLUX.2-klein-4B-GGUF",""],
    ["Q4_K_M",2.6,"https://huggingface.co/unsloth/FLUX.2-klein-4B-GGUF",""],
    ["Q3_K_S",2.1,"https://huggingface.co/unsloth/FLUX.2-klein-4B-GGUF",""],
    ["Q2_K",1.83,"https://huggingface.co/unsloth/FLUX.2-klein-4B-GGUF",""]
  ]},
  {key:"9B Base",name:"Base",rows:[
    ["BF16",18.16,"https://huggingface.co/black-forest-labs/FLUX.2-klein-base-9B",""],
    ["FP8",9.57,"https://huggingface.co/black-forest-labs/FLUX.2-klein-base-9b-fp8",""],
    ["INT8",9.41,"https://huggingface.co/Botoni/Flux-2-Klein-INT8-ConvRot-Collection","ConvRot"],
    ["NVFP4",5.81,"https://huggingface.co/black-forest-labs/FLUX.2-klein-base-9b-nvfp4",""],
    ["Q8_0",9.98,"https://huggingface.co/unsloth/FLUX.2-klein-base-9B-GGUF",""],
    ["Q6_K",7.94,"https://huggingface.co/unsloth/FLUX.2-klein-base-9B-GGUF",""],
    ["Q5_K_M",7.02,"https://huggingface.co/unsloth/FLUX.2-klein-base-9B-GGUF",""],
    ["Q4_K_M",5.91,"https://huggingface.co/unsloth/FLUX.2-klein-base-9B-GGUF",""],
    ["Q3_K_S",4.69,"https://huggingface.co/unsloth/FLUX.2-klein-base-9B-GGUF",""],
    ["Q2_K",3.4,"https://huggingface.co/unsloth/FLUX.2-klein-base-9B-GGUF",""]
  ]},
  {key:"9B KV",name:"KV",rows:[
    ["BF16",18.16,"https://huggingface.co/black-forest-labs/FLUX.2-klein-9b-kv",""],
    ["FP8",9.82,"https://huggingface.co/black-forest-labs/FLUX.2-klein-9b-kv-fp8",""],
    ["INT8",9.44,"https://huggingface.co/wraps/FLUX.2-klein-9B-KV-INT8-ConvRot-ComfyUI","ConvRot"],
    ["NVFP4",5.62,"https://huggingface.co/ApacheOne/FLUX.2-klein-9b-kv-nvfp4_mixed",""],
    ["Q8_0",9.98,"https://huggingface.co/QuantStack/FLUX.2-Klein-9B-KV-GGUF",""],
    ["Q6_K",7.87,"https://huggingface.co/QuantStack/FLUX.2-Klein-9B-KV-GGUF",""],
    ["Q5_K_M",6.81,"https://huggingface.co/QuantStack/FLUX.2-Klein-9B-KV-GGUF",""],
    ["Q4_K_M",5.72,"https://huggingface.co/QuantStack/FLUX.2-Klein-9B-KV-GGUF",""],
    ["Q3_K_S",4.46,"https://huggingface.co/QuantStack/FLUX.2-Klein-9B-KV-GGUF",""],
    ["Q2_K",3.57,"https://huggingface.co/QuantStack/FLUX.2-Klein-9B-KV-GGUF",""]
  ]},
  {key:"9B Distilled",name:"Distilled",rows:[
    ["BF16",18.16,"https://huggingface.co/black-forest-labs/FLUX.2-klein-9B",""],
    ["FP8",9.43,"https://huggingface.co/black-forest-labs/FLUX.2-klein-9b-fp8",""],
    ["INT8",9.44,"https://huggingface.co/Botoni/Flux-2-Klein-INT8-ConvRot-Collection","ConvRot"],
    ["NVFP4",5.76,"https://huggingface.co/black-forest-labs/FLUX.2-klein-9b-nvfp4",""],
    ["Q8_0",10.25,"https://huggingface.co/unsloth/FLUX.2-klein-9B-GGUF",""],
    ["Q6_K",7.87,"https://huggingface.co/unsloth/FLUX.2-klein-9B-GGUF",""],
    ["Q5_K_M",7.02,"https://huggingface.co/unsloth/FLUX.2-klein-9B-GGUF",""],
    ["Q4_K_M",5.67,"https://huggingface.co/unsloth/FLUX.2-klein-9B-GGUF",""],
    ["Q3_K_S",4.69,"https://huggingface.co/unsloth/FLUX.2-klein-9B-GGUF",""],
    ["Q2_K",3.4,"https://huggingface.co/unsloth/FLUX.2-klein-9B-GGUF",""]
  ]},
  {key:"Dev 32B",name:"Dev",rows:[
    ["BF16",64.45,"https://huggingface.co/black-forest-labs/FLUX.2-dev",""],
    ["FP8 mixed",35.46,"https://huggingface.co/Comfy-Org/flux2-dev",""],
    ["INT8",38.79,"https://huggingface.co/AX1Y2JP/FLUX.2-dev-INT8-ConvRot","ConvRot"],
    ["NVFP4",21.04,"https://huggingface.co/black-forest-labs/FLUX.2-dev-NVFP4",""],
    ["NF4",18.13,"https://huggingface.co/diffusers/FLUX.2-dev-bnb-4bit","bitsandbytes"],
    ["Q8_0",35.0,"https://huggingface.co/city96/FLUX.2-dev-gguf",""],
    ["Q6_K",27.4,"https://huggingface.co/city96/FLUX.2-dev-gguf",""],
    ["Q5_K_M",24.06,"https://huggingface.co/city96/FLUX.2-dev-gguf",""],
    ["Q4_K_M",20.08,"https://huggingface.co/city96/FLUX.2-dev-gguf",""],
    ["Q3_K_S",15.78,"https://huggingface.co/city96/FLUX.2-dev-gguf",""],
    ["Q2_K",12.86,"https://huggingface.co/city96/FLUX.2-dev-gguf",""]
  ]}
];
const groups=[['Klein 4B',0,2],['Klein 9B',2,3],['FLUX.2 32B',5,1]];
function branch(b){
 const row=([label,size,url,detail])=>`<a href="${url}" target="_blank" rel="noopener" class="${b.key==='9B Distilled'&&['INT8','Q4_K_M'].includes(label)?'is-recommended':''}" title="${detail||label}"><span>${label}</span><b>${size===null?'—':size.toFixed(2)}</b></a>`;
 const native=b.rows.filter(r=>!r[0].startsWith('Q')),gguf=b.rows.filter(r=>r[0].startsWith('Q'));
 return `<section class="if-flux-branch"><h4 data-no-i18n>${b.name}</h4><small>Format · GB</small><div class="if-flux-native">${native.map(row).join('')}</div><small>GGUF · GB</small>${gguf.map(row).join('')}</section>`;
}
export function fluxChart(){return `<div class="if-flux-scroll"><div class="if-flux-grid">${groups.map(([name,start,count])=>`<section class="if-flux-family"><h3>${name}</h3><div class="if-flux-branches" style="--branches:${count}">${branches.slice(start,start+count).map(branch).join('')}</div></section>`).join('')}<section class="if-flux-family"><h3>API</h3><div class="if-flux-branch if-flux-api"><h4>Pro</h4><h4>Flex</h4><h4>Max</h4><p>Runs in the cloud. No local weights to download.</p></div></section></div></div><p class="if-flux-note">Model files only, without the text encoder or VAE. Click a quantization to open its source. NF4 for Dev is the total of two files. Checked 14 November 2026.</p>`;}

