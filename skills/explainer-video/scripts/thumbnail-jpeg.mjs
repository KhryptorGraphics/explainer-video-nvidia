// Headless-Chrome counterpart of thumbnail-jpeg.swift for Linux and Windows.
import fs from 'node:fs'
import path from 'node:path'
import {evaluateWithin,withBrowser} from '../../../core/render/browser.mjs'

export async function exportJpegs(dir){
 const names=['A','B','C']
 const jpgs=await withBrowser(async browser=>{
  const page=await browser.newPage()
  await page.setContent('<!doctype html><meta http-equiv="Content-Security-Policy" content="default-src \'none\';img-src data:">')
  const out=[]
  for(const name of names){
   const svg=fs.readFileSync(path.join(dir,name+'.svg')).toString('base64')
   out.push(await evaluateWithin(page,async payload=>{
    const img=new Image()
    img.src='data:image/svg+xml;base64,'+payload
    await img.decode()
    const cv=document.createElement('canvas')
    cv.width=img.naturalWidth;cv.height=img.naturalHeight
    cv.getContext('2d').drawImage(img,0,0)
    return cv.toDataURL('image/jpeg',0.94).split(',')[1]
   },svg))
  }
  return out
 })
 names.forEach((name,i)=>fs.writeFileSync(path.join(dir,name+'.jpg'),Buffer.from(jpgs[i],'base64'),{flag:'wx'}))
}
