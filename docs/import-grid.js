// Parse tab-separated spreadsheet data, including quoted multiline cells.
export function spreadsheetRows(text) {
  const rows=[];
  let row=[],cell='',quoted=false,closed=false;
  const finishCell=()=>{row.push(cell);cell='';closed=false;};
  for(let i=0;i<text.length;i++){
    const char=text[i];
    if(quoted){
      if(char==='"'){
        if(text[i+1]==='"'){cell+='"';i++;}
        else {quoted=false;closed=true;}
      }else cell+=char;
    }else if(char==='\t'||char==='\n'||char==='\r'){
      finishCell();
      if(char!=='\t'){rows.push(row);row=[];if(char==='\r'&&text[i+1]==='\n')i++;}
    }else if(closed)throw new Error('Zkopírovaná tabulka má neplatné uvozovky.');
    else if(char==='"'&&cell==='')quoted=true;
    else cell+=char;
  }
  if(quoted)throw new Error('Zkopírovaná tabulka má neuzavřené uvozovky.');
  if(row.length||cell!==''||closed){finishCell();rows.push(row);}
  return rows;
}
