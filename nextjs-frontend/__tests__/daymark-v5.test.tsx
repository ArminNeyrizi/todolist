import "@testing-library/jest-dom";
import {fireEvent,render,screen,waitFor} from "@testing-library/react";
import DaymarkWorkspace from "../components/daymark/workspace";
import {blankOrganizer,STORAGE_KEY} from "../components/daymark/types";
jest.mock("../components/actions/logout-action",()=>({logout:jest.fn()}));
beforeEach(()=>{localStorage.clear();sessionStorage.clear();let seq=0;Object.defineProperty(window.crypto,"randomUUID",{configurable:true,value:()=>`12345678-1234-4234-8234-${String(++seq).padStart(12,"0")}`});localStorage.setItem(STORAGE_KEY,JSON.stringify({tasks:[],projects:[],organizer:blankOrganizer()}))});
test("tap grid saves adjacent slots as one tagged log and undo removes it",async()=>{
 render(<DaymarkWorkspace/>);
 fireEvent.click(await screen.findByRole("button",{name:"Time planner"}));
 fireEvent.click(await screen.findByRole("button",{name:"Tap grid"}));
 fireEvent.change(screen.getByLabelText("Activity title"),{target:{value:"Study circuits"}});
 fireEvent.change(screen.getByLabelText("Custom tags"),{target:{value:"university,exam"}});
 fireEvent.click(screen.getByRole("button",{name:"08:00 available"}));
 fireEvent.click(screen.getByRole("button",{name:"08:30 available"}));
 fireEvent.click(screen.getByRole("button",{name:"Save slots"}));
 await waitFor(()=>{const entries=JSON.parse(localStorage.getItem("daymark-time-v3")||"[]");expect(entries).toHaveLength(1);expect(entries[0].data).toMatchObject({title:"Study circuits",minutes:60,tags:["university","exam"]})});
 fireEvent.click(screen.getByRole("button",{name:"Undo last save"}));
 await waitFor(()=>expect(JSON.parse(localStorage.getItem("daymark-time-v3")||"[]")).toHaveLength(0));
});
test("integrations require an account in guest mode",async()=>{
 render(<DaymarkWorkspace/>);fireEvent.click(await screen.findByRole("button",{name:"Integrations & AI"}));
 expect(await screen.findByText("Connect your workspace")).toBeInTheDocument();
 expect(screen.getByRole("link",{name:"Sign in"})).toHaveAttribute("href","/login");
});
