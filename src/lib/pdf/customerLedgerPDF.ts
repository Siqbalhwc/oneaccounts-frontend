import { getActiveCurrency } from "@/lib/baseCurrency"
import jsPDF from "jspdf"
import { enableUnicodeText } from "./unicodeText"
import { addPageNumbersOnly, contactBottomY } from "./reportCommon"
import autoTable from "jspdf-autotable"
import { fmtMoney } from "../money"

const NAVY   = [7,8,91] as [number,number,number]
const DARK   = [17,24,39] as [number,number,number]
const MUTED  = [107,114,128] as [number,number,number]
const BORDER = [229,231,235] as [number,number,number]
const WHITE  = [255,255,255] as [number,number,number]
const ROW_ALT = [248,249,252] as [number,number,number]

// plain number: the column headers say (PKR)
const pkr = (n:number) => fmtMoney(n)
async function loadImage(url:string):Promise<string|null>{ try{const r=await fetch(url);if(!r.ok)return null;const b=await r.blob();return new Promise(res=>{const reader=new FileReader();reader.onload=()=>res(reader.result as string);reader.onerror=()=>res("");reader.readAsDataURL(b)})}catch{return null} }

export interface LedgerLine{ date:string; entry_no:string; description:string; debit:number; credit:number; running_balance:number; isOpening?:boolean; debitFc?:number|null; creditFc?:number|null; runningFc?:number|null }
export interface CustomerLedgerPDFData{ companyName:string; companyAddress?:string; companyPhone?:string; companyEmail?:string; companyTagline:string; logoUrl?:string|null; customerName:string; customerCode:string; startDate:string; endDate:string; totalDebit:number; totalCredit:number; closingBalance:number; ledgerLines:LedgerLine[]; currency?:string; totalDebitFc?:number; totalCreditFc?:number; closingBalanceFc?:number }

export async function generateCustomerLedgerPDF(data:CustomerLedgerPDFData):Promise<jsPDF>{
  const doc = new jsPDF({orientation:"landscape",unit:"mm",format:"a4"})
  enableUnicodeText(doc)
  const PW=297,PH=210,ML=14,MR=14
  const LOGO_SIZE=20,LOGO_X=ML,LOGO_Y=7
  let logoData:string|null=null
  if(data.logoUrl) logoData=await loadImage(data.logoUrl)
  if(logoData) doc.addImage(logoData,"PNG",LOGO_X,LOGO_Y,LOGO_SIZE,LOGO_SIZE)
  const textX=logoData?LOGO_X+LOGO_SIZE+5:ML
  doc.setTextColor(...NAVY).setFont("helvetica","bold").setFontSize(14).text(data.companyName||"",textX,LOGO_Y+7)
  doc.setFont("helvetica","normal").setFontSize(8.5).setTextColor(...MUTED).text(data.companyTagline||"",textX,LOGO_Y+13)
  let infoY=LOGO_Y+19
  if(data.companyAddress){doc.text(data.companyAddress,textX,infoY);infoY+=4}
  if(data.companyPhone){doc.text("Phone: "+data.companyPhone,textX,infoY);infoY+=4}
  if(data.companyEmail){doc.text("Email: "+data.companyEmail,textX,infoY)}
  doc.setFont("helvetica","bold").setFontSize(24).setTextColor(...NAVY).text("CUSTOMER LEDGER",PW-MR,LOGO_Y+8,{align:"right"})
  doc.setFont("helvetica","normal").setFontSize(8.5).setTextColor(...MUTED).text(`${data.customerCode} – ${data.customerName}`,PW-MR,LOGO_Y+16,{align:"right"})
  doc.text(`From: ${data.startDate}  To: ${data.endDate}`,PW-MR,LOGO_Y+21,{align:"right"})
  const HEADER_BOTTOM=Math.max(LOGO_Y+LOGO_SIZE+5,contactBottomY(LOGO_Y,data))
  doc.setDrawColor(...NAVY).setLineWidth(0.6).line(ML,HEADER_BOTTOM,PW-MR,HEADER_BOTTOM)
  let Y=HEADER_BOTTOM+6
  // Multi-Currency: a foreign party prints its own currency first and the PKR book value underneath
  const fcm=!!data.currency&&data.currency!=="PKR"
  const cc=fcm?(data.currency as string):getActiveCurrency()
  const headers=["Date","Entry #","Description",`Debit (${cc})`,`Credit (${cc})`,`Balance (${cc})`]
  const dc=(l:LedgerLine)=>fcm?((l.debitFc&&l.debitFc>0?pkr(l.debitFc):"–")+(l.debit>0?"\n"+getActiveCurrency()+" "+pkr(l.debit):"")):(l.debit>0?pkr(l.debit):"–")
  const crd=(l:LedgerLine)=>fcm?((l.creditFc&&l.creditFc>0?pkr(l.creditFc):"–")+(l.credit>0?"\n"+getActiveCurrency()+" "+pkr(l.credit):"")):(l.credit>0?pkr(l.credit):"–")
  const bl=(l:LedgerLine)=>fcm?(pkr(l.runningFc||0)+((l.runningFc||0)>=0?" Dr":" Cr")+"\n"+getActiveCurrency()+" "+pkr(l.running_balance)):(pkr(l.running_balance)+(l.running_balance>=0?" Dr":" Cr"))
  const rows:any[]=data.ledgerLines.map(l=>[l.isOpening?"":l.date,l.entry_no,l.description,dc(l),crd(l),bl(l)])
  rows.push(["","","Total",fcm?pkr(data.totalDebitFc||0)+"\n"+getActiveCurrency()+" "+pkr(data.totalDebit):pkr(data.totalDebit),fcm?pkr(data.totalCreditFc||0)+"\n"+getActiveCurrency()+" "+pkr(data.totalCredit):pkr(data.totalCredit),fcm?pkr(data.closingBalanceFc||0)+"\n"+getActiveCurrency()+" "+pkr(data.closingBalance):pkr(data.closingBalance)])

  autoTable(doc,{
    startY:Y,margin:{left:ML,right:MR,bottom:18},head:[headers],body:rows,
    styles:{fontSize:7.5,cellPadding:{top:2,bottom:2,left:2,right:2},textColor:DARK,lineColor:BORDER,lineWidth:0.2},
    headStyles:{fillColor:NAVY,textColor:WHITE,fontStyle:"bold",fontSize:8},
    alternateRowStyles:{fillColor:ROW_ALT},
    columnStyles:{
      0:{cellWidth:28},
      1:{cellWidth:30},
      2:{cellWidth:"auto"},
      3:{cellWidth:38,halign:"right"},
      4:{cellWidth:38,halign:"right"},
      5:{cellWidth:42,halign:"right"},
    },
    didParseCell:(hookData)=>{
      // Center the header text for Debit, Credit, Balance
      if (hookData.section === 'head' && hookData.column.index >= 3) {
        hookData.cell.styles.halign = 'center'
      }
      const rowData=hookData.row.raw as string[]
      if(rowData && rowData[2]==="Opening Balance"){hookData.cell.styles.fontStyle="bold";hookData.cell.styles.fillColor=[240,240,245]}
      if(rowData && rowData[2]==="Total"){hookData.cell.styles.fontStyle="bold";hookData.cell.styles.fillColor=NAVY;hookData.cell.styles.textColor=WHITE}
    }
  })

  doc.setDrawColor(...NAVY).setLineWidth(0.4).line(ML,PH-14,PW-MR,PH-14)
  doc.setFont("helvetica","normal").setFontSize(7.5).setTextColor(...MUTED).text(`Generated by ${data.companyName}  ·  ${data.companyTagline}`,PW/2,PH-8,{align:"center"})
  addPageNumbersOnly(doc)
  return doc
}
