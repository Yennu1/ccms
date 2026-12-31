import { useState, useEffect } from 'react'
import { useNavigate } from 'react-router-dom'
import { useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { z } from 'zod'
import { toast } from 'sonner'
import { supabase } from '../../lib/supabase'
import { useAuth } from '../../contexts/AuthContext'
import { useMoney } from '../../contexts/CurrencyContext'
import { ExpenseForm, expenseFields } from '../../components/ExpenseForm'
import type { ExpenseFormValues } from '../../components/ExpenseForm'

const expenseSchema = z.object(expenseFields)

interface DbOption { id: string; name: string }

export function AddExpensePage() {
  const { formatMoney } = useMoney()
  const navigate = useNavigate()
  const { user } = useAuth()
  const isSuperAdmin = user?.role === 'super_admin'

  const [categories,  setCategories]  = useState<DbOption[]>([])
  const [branches,    setBranches]    = useState<DbOption[]>([])
  const [dataLoading, setDataLoading] = useState(true)
  const [submitting,  setSubmitting]  = useState(false)

  const form = useForm<ExpenseFormValues>({
    resolver: zodResolver(expenseSchema),
    defaultValues: {
      payment_method: 'cash',
      expense_date: new Date().toISOString().split('T')[0],
    },
  })
  const { setValue, setError, setFocus, clearErrors } = form

  useEffect(() => {
    if (!user?.org_id) return
    const load = async () => {
      setDataLoading(true)
      const [catRes, branchRes] = await Promise.all([
        supabase.from('transaction_categories')
          .select('id, name')
          .eq('org_id', user.org_id)
          .eq('type', 'expense')
          .order('name'),
        supabase.from('branches')
          .select('id, name')
          .eq('org_id', user.org_id),
      ])
      if (!catRes.error) setCategories(catRes.data ?? [])
      if (!branchRes.error) setBranches(branchRes.data ?? [])
      setDataLoading(false)
    }
    load()
  }, [user?.org_id])

  // Most churches have one branch, so there is nothing to choose. This waits for the list to be on the page.
  useEffect(() => {
    if (branches.length === 1) setValue('branch_id', branches[0].id)
  }, [branches, setValue])

  const save = async (data: ExpenseFormValues, addAnother: boolean) => {
    if (!user) return

    if (isSuperAdmin && !data.branch_id) {
      setError('branch_id', { message: 'Please select a branch' })
      return
    }

    setSubmitting(true)
    const { error } = await supabase.from('expenses').insert({
      org_id:         user.org_id,
      branch_id:      isSuperAdmin ? data.branch_id : user.branch_id,
      category_id:    data.category_id,
      amount:         data.amount,
      payment_method: data.payment_method,
      expense_date:   data.expense_date,
      notes:          data.notes?.trim() || null,
      recorded_by:    user.id,
    })
    setSubmitting(false)
    if (error) {
      toast.error(error.message)
      return
    }
    if (addAnother) {
      // Keep the branch, date and payment method; the next bill has its own category and amount.
      toast.success(`${formatMoney(data.amount)} expense saved`)
      setValue('category_id', '')
      setValue('amount', undefined as unknown as number)
      setValue('notes', '')
      clearErrors()
      setFocus('category_id')
      return
    }
    toast.success('Expense recorded successfully')
    navigate('/donations/expenses')
  }

  return (
    <ExpenseForm
      title="Record Expense"
      subtitle="Log money the church has spent"
      form={form}
      categories={categories}
      branches={branches}
      loading={dataLoading}
      submitting={submitting}
      saveLabel="Save Expense"
      recordedBy={user?.full_name}
      onBack={() => navigate('/donations/expenses')}
      onSave={data => save(data, false)}
      onSaveAnother={data => save(data, true)}
    />
  )
}
