import { describe, expect, it, vi } from "vitest";
import { TFile } from "obsidian";
import { getUniqueImagePath, imageEmbedLink, imageFileName, importImage, isImageFile } from "../src/images/ImageImporter";

describe("ImageImporter", () => {
  it("recognizes image MIME types and common image extensions", () => {
    expect(isImageFile({ name: "photo", type: "image/jpeg", arrayBuffer: vi.fn() })).toBe(true);
    expect(isImageFile({ name: "photo.webp", type: "", arrayBuffer: vi.fn() })).toBe(true);
    expect(isImageFile({ name: "notes.txt", type: "text/plain", arrayBuffer: vi.fn() })).toBe(false);
  });

  it("creates a safe, stable image filename", () => {
    expect(imageFileName({ name: "IMG_0012.JPG", type: "image/jpeg" })).toBe("IMG_0012.jpg");
    expect(imageFileName({ name: "手机照片", type: "image/png" })).toBe("手机照片.png");
  });

  it("adds a suffix when the attachment filename already exists", () => {
    const existing = new Set(["Attachments/photo.png", "Attachments/photo 2.png"]);
    const vault = { getAbstractFileByPath: (path: string) => existing.has(path) ? new TFile() : null };
    expect(getUniqueImagePath(vault, "Attachments", "photo.png")).toBe("Attachments/photo 3.png");
  });

  it("imports into the dedicated folder even when Obsidian defaults to root and generates an embed", async () => {
    const binary = new ArrayBuffer(3);
    const createdFile = Object.assign(new TFile(), { path: "Attachments/Deepdian/photo.jpg" });
    const createBinary = vi.fn().mockResolvedValue(createdFile);
    const app = {
      vault: {
        getAbstractFileByPath: vi.fn().mockReturnValue(null),
        createBinary,
        createFolder: vi.fn().mockResolvedValue({})
      },
      fileManager: {
        getNewFileParent: vi.fn().mockReturnValue({ path: "/" }),
        generateMarkdownLink: vi.fn().mockReturnValue("[[photo.jpg]]")
      }
    };
    const image = {
      name: "photo.jpg",
      type: "image/jpeg",
      arrayBuffer: vi.fn().mockResolvedValue(binary)
    };

    const imported = await importImage(app, image, "Notes/today.md");

    expect(imported).toBe(createdFile);
    expect(app.fileManager.getNewFileParent).not.toHaveBeenCalled();
    expect(app.vault.createFolder).toHaveBeenCalledWith("Attachments");
    expect(app.vault.createFolder).toHaveBeenCalledWith("Attachments/Deepdian");
    expect(createBinary).toHaveBeenCalledWith("Attachments/Deepdian/photo.jpg", binary);
    expect(imageEmbedLink(app, createdFile, "Notes/today.md")).toBe("![[photo.jpg]]");
  });
});

it("does not fall back to root when the attachment directory is a file",async()=>{
 const createBinary=vi.fn();const app={vault:{getAbstractFileByPath:()=>new TFile(),createFolder:vi.fn(),createBinary},fileManager:{getNewFileParent:vi.fn(),generateMarkdownLink:vi.fn()}};
 await expect(importImage(app,{name:"photo.png",type:"image/png",arrayBuffer:async()=>new ArrayBuffer(1)},"")).rejects.toThrow();expect(createBinary).not.toHaveBeenCalled();
});
it("keeps existing uploaded images and adds a suffix",async()=>{
 const createBinary=vi.fn().mockResolvedValue(new TFile());const app={vault:{getAbstractFileByPath:(path:string)=>path.endsWith("photo.png")?new TFile():path==="Attachments"||path==="Attachments/Deepdian"?{} as TFile:null,createFolder:vi.fn(),createBinary},fileManager:{getNewFileParent:vi.fn().mockReturnValue({path:"/"}),generateMarkdownLink:vi.fn()}};
 const data=new ArrayBuffer(1);await importImage(app,{name:"photo.png",type:"image/png",arrayBuffer:async()=>data},"");expect(createBinary).toHaveBeenCalledWith("Attachments/Deepdian/photo 2.png",data);expect(app.vault.createFolder).not.toHaveBeenCalled();
});
