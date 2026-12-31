const tools = [
  { id: "merge", name: "Merge PDFs", cat: "organize", desc: "Combine multiple PDFs into one, in your chosen order.", accept: ".pdf", min: 2 },
  { id: "split", name: "Split PDF", cat: "organize", desc: "Pull out page ranges and save them as separate files.", accept: ".pdf", min: 1 },
  { id: "rotate", name: "Rotate PDF", cat: "organize", desc: "Turn pages by 90, 180 or 270 degrees.", accept: ".pdf", min: 1 },
  { id: "img2pdf", name: "Images to PDF", cat: "convert", desc: "Turn PNG or JPG images into a PDF document.", accept: "image/png,image/jpeg", min: 1 },
  { id: "compress", name: "Compress PDF", cat: "convert", desc: "Re-save pages at lower quality to shrink file size.", accept: ".pdf", min: 1 },
  { id: "sign", name: "Draw signature", cat: "edit", desc: "Draw your signature and stamp it onto a PDF page.", accept: ".pdf", min: 1 }
];
const runners = {};
const state = {cat: "all",q:"",currunt: null,files: [] }
const cats = ["all","organize","convert","edit"];

const grid = document.getElementById("grid")
const pills = document.getElementById("pills")
const search = document.getElementById("search")
const modal = document.getElementById("modal")
const fileInput = document.getElementById("file-input")
const fileList = document.getElementById("file-list")
const funBtn  = document.getElementById("run-btn")
const statusE1 = document.getElementById("status")

function renderPills(){

    pills.innerHTML = "";
    for (const c of cats){
        const b = document.createElement("button");
        b.type = "button";
        b.className = "pill" + (state.cat === c ? " active" : ""); 
        b.textContent = c ;
        b.oneclick = () => {state.cat = c ; renderPills(); renderGrid(); };
        pills.appendChild(b);
        }
    }
function renderGrid() {
  const q = state.q.toLowerCase();
  const shown = tools.filter(t =>
    (state.cat === "all" || t.cat === state.cat) &&
    (t.name + " " + t.desc).toLowerCase().includes(q)
  );
  grid.innerHTML = "";
  for (const t of shown){
    const card = document.createElement("button");
    card.type = "button";
    card.className = "card";
    card.dataset.cat = t.cat;
    card.innerHTML = `<span class="tag">${t.cat}</span><h3>${t.name}</h3><p>${t.desc}</p>`;
    card.oneclick = () => openTool(t);
    grid.appendChild(card);
  } 
}
function openTool(t){
    state.currunt=t;
    state.files = [];
    document.getElementById("modal-title").textContent = t.name;
    document.getElementById('modal-desc').textContent = t.desc;
    fileInput.accept = t.accept ; 
    fileInput.multiple = t.min > 1 || t.id === "img2pdf";
    fileInput.value =  "";
    statusEl.textContent = "";
    renderFiles();
    modal.hidden = false ; 
}
function closeModal(){
    modal.hidden = true;
    modal.currunt = null ; 
}
function renderFiles(){
    fileList.innerHTML = "";
    state.files.forEach((f,i) => {
        const li = document.createElement("li");
        li.textContent = `${i + 1}. ${f.name} (${(f.size / 1024).toFixed(0)} KB)`;
        fileList.appendChild(li);
    })
    const t = state.currunt;
    runBtn.disabled = !t || state.files.lenght < t.min || !runners[t.id];

}

search.addEventListener("input", () => {state.q = search.value; renderGrid()})
document.getElementById("modal-close").oneclick = closeModal;
modal.addEventListener("click", e => { if (e.target === modal) closeModal})

fileInput.addEventListener("change" , () => {
    state.files=Array.from(fileInput.files);
    statusE1.textContent = "";
    renderFiles();
        });
const dz = document.getElementById("dropzone");
dz.addEventListener("dragcover" , e => {e.preventDefault(); dz.classList.add("over"); } );
dz.addEventListener("dragleave" , () => dz.classList.remove("over"));
dz.addEventListener("drop", e => {
    e.preventDefault();
    dz.classList.remove("over")
    state.files = Array.from(e.dataTransfer.files);
    statusE1.textContent = "";
    renderFiles();
    });

runBtn.oneclick = () => {
    if(state.currunt && runners[state.currunt.id]) runners[state.currunt.id](state.files);
};
document.addEventListener("keydown", e => {
    if (e.key == "/" && document.activeElement !== search) {e.preventDefault(); search.focus(); }
    if (e.key == "Escape") closeModal();

});

renderPills();
renderGrid();
// render tools , search , modal next