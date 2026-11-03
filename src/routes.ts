import { action, render, RequireAuthLayer, RequireGuestLayer } from '@popcomputer/web/effect'
import { betterAuthLogoutAction } from '@popcomputer/web/auth'
import {
  completeTask,
  createTask,
  deleteActivity,
  listTasks,
  logCompanyActivity,
  logContactActivity,
  logDealActivity,
} from './actions/activities'
import { startDemo } from './actions/auth'
import {
  createCompany,
  deleteCompany,
  editCompany,
  listCompanies,
  showCompany,
  updateCompany,
} from './actions/companies'
import {
  createContact,
  deleteContact,
  editContact,
  listContacts,
  newContact,
  showContact,
  updateContact,
} from './actions/contacts'
import { showDashboard } from './actions/dashboard'
import { createDeal, deleteDeal, editDeal, moveDeal, newDeal, showBoard, showDeal, updateDeal } from './actions/deals'
import { routes } from './app'
import { paths } from './paths'

// Nobody registers: the sign-in page starts the demo, as a guest.
routes
  .provide(RequireGuestLayer)
  .get(paths.login, action(render('Auth/Login')))
  .post(paths.login, startDemo)

routes.post(paths.logout, betterAuthLogoutAction({ redirectTo: paths.login }))

routes
  .provide(RequireAuthLayer)
  .get(paths.dashboard, showDashboard)

  .get(paths.pipeline, showBoard)
  .get(paths.newDeal, newDeal)
  .post(paths.pipeline, createDeal)
  .get(paths.deal, showDeal)
  .get(paths.editDeal, editDeal)
  .put(paths.deal, updateDeal)
  .delete(paths.deal, deleteDeal)
  .patch(paths.dealStage, moveDeal)
  .post(paths.dealActivities, logDealActivity)

  .get(paths.contacts, listContacts)
  .get(paths.newContact, newContact)
  .post(paths.contacts, createContact)
  .get(paths.contact, showContact)
  .get(paths.editContact, editContact)
  .put(paths.contact, updateContact)
  .delete(paths.contact, deleteContact)
  .post(paths.contactActivities, logContactActivity)

  .get(paths.companies, listCompanies)
  .get(paths.newCompany, action(render('Companies/Create')))
  .post(paths.companies, createCompany)
  .get(paths.company, showCompany)
  .get(paths.editCompany, editCompany)
  .put(paths.company, updateCompany)
  .delete(paths.company, deleteCompany)
  .post(paths.companyActivities, logCompanyActivity)

  .get(paths.tasks, listTasks)
  .post(paths.tasks, createTask)
  .patch(paths.activity, completeTask)
  .delete(paths.activity, deleteActivity)
