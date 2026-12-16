import "@testing-library/jest-dom";
import {fireEvent,render,screen,waitFor,within} from "@testing-library/react";
import DaymarkWorkspace from "../components/daymark/workspace";
import {blankOrganizer,STORAGE_KEY,type Workspace} from "../components/daymark/types";
jest.mock("../components/actions/logout-action",()=>({logout:jest.fn()}));
beforeEach(()=>{localStorage.clear();sessionStorage.clear();let seq=0;Object.defineProperty(window.crypto,"randomUUID",{configurable:true,value:()=>`12345678-1234-4234-8234-${String(++seq).padStart(12,"0")}`});localStorage.setItem(STORAGE_KEY,JSON.stringify({tasks:[],projects:[],organizer:blankOrganizer()}))});
test("standalone tag creation, color and persistence without any task",async()=>{
 const {unmount}=render(<DaymarkWorkspace/>);
 await waitFor(()=>expect(screen.getAllByRole("button",{name:"New task"})[0]).toBeEnabled());
 fireEvent.click(screen.getAllByRole("button",{name:"Tags"})[0]);
 fireEvent.click(screen.getByRole("button",{name:"New tag"}));
 fireEvent.change(screen.getByLabelText("Tag name"),{target:{value:"Research"}});
 fireEvent.click(screen.getByRole("button",{name:"violet"}));
 fireEvent.click(screen.getByRole("button",{name:"Create tag"}));
 await waitFor(()=>{const ws:Workspace=JSON.parse(localStorage.getItem(STORAGE_KEY)!);expect(ws.organizer?.tag_catalog).toEqual([expect.objectContaining({name:"Research",color:"violet"})]);expect(ws.tasks).toHaveLength(0)});
 unmount();
 render(<DaymarkWorkspace/>);
 await waitFor(()=>expect(screen.getAllByRole("button",{name:"New task"})[0]).toBeEnabled());
 fireEvent.click(screen.getAllByRole("button",{name:"Tags"})[0]);
 expect(within(document.querySelector(".dm-tag-library") as HTMLElement).getByRole("button",{name:/Research/})).toBeInTheDocument();
});
test("GitHub is available as a dedicated view and requires an account in guest mode",async()=>{
 render(<DaymarkWorkspace/>);
 fireEvent.click(await screen.findByRole("button",{name:"GitHub Issues"}));
 expect(await screen.findByText("Connect GitHub")).toBeInTheDocument();
 expect(screen.getByRole("link",{name:"Sign in"})).toHaveAttribute("href","/login");
});
